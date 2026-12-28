-- Additive migration: no changes to stock quantities, product IDs or existing sales.
begin;
alter table public.sales add column if not exists order_id text;
create index if not exists sm_sales_date_idx on public.sales(created_at);

create table if not exists public.sm_alert_state (
  product_id text not null,
  scope text not null, -- model or size:<printed size>
  remaining integer not null check (remaining >= 0),
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key(product_id, scope)
);
create table if not exists public.sm_automation_jobs (
  id bigint generated always as identity primary key,
  job_key text not null unique,
  kind text not null check (kind in ('low','daily','daily_items')),
  params jsonb not null check (jsonb_typeof(params) = 'array'),
  product_id text,
  scope text,
  revision bigint,
  remaining integer,
  status text not null default 'pending' check(status in ('pending','processing','accepted','retry','failed','uncertain','superseded')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  claimed_at timestamptz,
  accepted_at timestamptz,
  provider_id text,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists sm_jobs_ready on public.sm_automation_jobs(status,available_at,id);
alter table public.sm_alert_state enable row level security;
alter table public.sm_automation_jobs enable row level security;
revoke all on public.sm_alert_state, public.sm_automation_jobs from anon, authenticated;
grant select,insert,update,delete on public.sm_alert_state,public.sm_automation_jobs to service_role;
grant usage, select on sequence public.sm_automation_jobs_id_seq to service_role;

-- Be conservative with legacy JSON: ignore invalid keys and non-integer quantities.
create or replace function public.sm_count_value(v jsonb) returns integer
language sql immutable set search_path = '' as $$
  select case when (v #>> '{}') ~ '^[0-9]{1,9}$' then (v #>> '{}')::integer else 0 end
$$;
create or replace function public.sm_available_sizes(data jsonb)
returns table(size text, remaining integer)
language sql immutable set search_path = '' as $$
  with maps as (
    select case when jsonb_typeof(data->'stock')='object' then data->'stock' else '{}'::jsonb end as stock,
           case when jsonb_typeof(data->'sold')='object' then data->'sold' else '{}'::jsonb end as sold
  ), keys as (
    select jsonb_object_keys(stock) as k from maps
    union select jsonb_object_keys(sold) from maps
  )
  select k, greatest(0,public.sm_count_value(stock->k)-public.sm_count_value(sold->k))
  from keys cross join maps
  where k ~ '^([1-9][0-9]?(\.5)?|[A-Z]{1,4}[0-9]{0,2})$'
$$;

-- A stock update and its alert event commit atomically. Same count = no new alert.
-- New products and restocks establish counts but do not trigger a "drop" alert.
create or replace function public.sm_stock_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_map jsonb := '{}'::jsonb;
  new_map jsonb := '{}'::jsonb;
  rec record;
  next_revision bigint;
  prev integer;
  title text;
  article text;
  color text;
begin
  if tg_op = 'DELETE' then
    update public.sm_automation_jobs set status='superseded'
      where product_id=old.id::text and status in ('pending','retry');
    delete from public.sm_alert_state where product_id=old.id::text;
    return old;
  end if;
  if tg_op='UPDATE' then old_map:=coalesce(old.sizes_stock,'{}'::jsonb); end if;
  new_map:=coalesce(new.sizes_stock,'{}'::jsonb);
  if tg_op='UPDATE' and old_map->'stock' is not distinct from new_map->'stock'
    and old_map->'sold' is not distinct from new_map->'sold' then return new; end if;

  title:=left(coalesce(nullif(concat_ws(' ',nullif(new.company_name,''),nullif(new.brand_name,''),nullif(new.model_number,'')),''),'Footwear'),120);
  article:=left(coalesce(nullif(new.article_number,''),nullif(new.model_number,''),'Not specified'),80);
  color:=left(coalesce(nullif(new.colour,''),'Not specified'),60);
  for rec in
    with a as (select * from public.sm_available_sizes(old_map)),
         b as (select * from public.sm_available_sizes(new_map))
    select 'size:'||coalesce(a.size,b.size) as scope, coalesce(a.remaining,0) as before_count, coalesce(b.remaining,0) as after_count
    from a full outer join b on a.size=b.size
    union all
    select 'model',coalesce((select sum(remaining)::integer from a),0),coalesce((select sum(remaining)::integer from b),0)
  loop
    prev:=rec.before_count;
    if tg_op='UPDATE' and prev=rec.after_count then continue; end if;
    insert into public.sm_alert_state(product_id,scope,remaining)
      values(new.id::text,rec.scope,rec.after_count)
      on conflict(product_id,scope) do update
      set remaining=excluded.remaining,revision=public.sm_alert_state.revision+1,updated_at=now()
      returning revision into next_revision;
    update public.sm_automation_jobs set status='superseded'
      where product_id=new.id::text and scope=rec.scope and status in ('pending','retry');
    if tg_op='UPDATE' and prev>rec.after_count and rec.after_count between 1 and 3 then
      insert into public.sm_automation_jobs(job_key,kind,params,product_id,scope,revision,remaining,available_at)
      values ('low:'||new.id::text||':'||rec.scope||':'||next_revision,'low',
        jsonb_build_array(title,article,color,case when rec.scope='model' then 'All sizes' else 'Size '||substring(rec.scope from 6) end,rec.after_count::text),
        new.id::text,rec.scope,next_revision,rec.after_count,now()+interval '30 seconds')
      on conflict(job_key) do nothing;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists sm_stock_alert on public.products;
create trigger sm_stock_alert after insert or update of sizes_stock or delete on public.products
for each row execute function public.sm_stock_changed();

-- Only one worker can claim a job. Expired claims are uncertain, not blindly retried.
create or replace function public.sm_claim_automation_job()
returns setof public.sm_automation_jobs language plpgsql security definer set search_path = '' as $$
begin
  update public.sm_automation_jobs set status='uncertain',last_error='Worker stopped before recording provider response'
    where status='processing' and claimed_at < now()-interval '5 minutes';
  update public.sm_automation_jobs j set status='superseded'
    where j.status in ('pending','retry') and j.kind='low' and not exists
      (select 1 from public.sm_alert_state s where (s.product_id,s.scope,s.revision,s.remaining)=(j.product_id,j.scope,j.revision,j.remaining));
  return query
  with picked as (
    select j.id from public.sm_automation_jobs j
    where j.status in ('pending','retry') and j.available_at<=now()
      and (j.kind <> 'daily_items' or exists(
        select 1 from public.sm_automation_jobs summary
        where summary.job_key=split_part(j.job_key,':',1)||':'||split_part(j.job_key,':',2)
        and summary.status='accepted'
      ))
      order by id for update skip locked limit 1
  )
  update public.sm_automation_jobs j set status='processing',claimed_at=now(),attempts=j.attempts+1
    from picked where j.id=picked.id returning j.*;
end $$;
revoke all on function public.sm_claim_automation_job() from public,anon,authenticated;
grant execute on function public.sm_claim_automation_job() to service_role;
revoke all on function public.sm_stock_changed() from public,anon,authenticated;
commit;
