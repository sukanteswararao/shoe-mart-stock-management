-- Run in a STAGING project after supabase-automation.sql.
-- All test rows are isolated in a temporary product table; final rollback leaves no traces.
begin;
create temporary table sm_test_products(
  id text primary key, company_name text, brand_name text, model_number text,
  article_number text, colour text, sizes_stock jsonb
);
create trigger sm_test_trigger after insert or update of sizes_stock or delete on sm_test_products
for each row execute function public.sm_stock_changed();
do $$
declare
  test_id text := 'sm-test-'||gen_random_uuid()::text;
  n integer;
begin
  insert into sm_test_products values (test_id,'Test','Test','Sample','01','Blue','{"stock":{"7":5,"8":4},"sold":{"7":0,"8":0}}');
  select count(*) into n from public.sm_automation_jobs where product_id=test_id;
  if n<>0 then raise exception 'Initial receiving should not alert'; end if;
  update sm_test_products set sizes_stock='{"stock":{"7":5,"8":4},"sold":{"7":2,"8":0}}' where id=test_id;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id and scope='size:7' and remaining=3 and status='pending';
  if n<>1 then raise exception 'Size 7 count 3 missing or duplicated'; end if;
  update sm_test_products set sizes_stock=sizes_stock where id=test_id;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id;
  if n<>1 then raise exception 'Same counts must not duplicate alert'; end if;
  update sm_test_products set sizes_stock='{"stock":{"7":5,"8":4},"sold":{"7":3,"8":3}}' where id=test_id;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id and status='pending';
  if n<>3 then raise exception 'Expected size 7, size 8 and model alerts'; end if;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id and status='superseded';
  if n<>1 then raise exception 'Older count was not superseded'; end if;
  update sm_test_products set sizes_stock='{"stock":{"7":9,"8":9},"sold":{"7":3,"8":3}}' where id=test_id;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id and status='pending';
  if n<>0 then raise exception 'Restock should supersede stale alerts'; end if;
  update sm_test_products set sizes_stock='{"stock":{"7":9,"8":9},"sold":{"7":7,"8":8}}' where id=test_id;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id and status='pending';
  if n<>3 then raise exception 'New shortage after restock must alert again'; end if;
  delete from sm_test_products where id=test_id;
  select count(*) into n from public.sm_automation_jobs where product_id=test_id and status='pending';
  if n<>0 then raise exception 'Deleted article should have no pending alerts'; end if;
  raise notice 'Shoe Mart automation database smoke test passed';
end $$;
rollback;
