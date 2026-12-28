-- Run AFTER migration, HTTPS deployment, approved templates, server secrets, and your approval to activate.
-- Enable pg_cron and pg_net in Supabase Dashboard > Database > Extensions first.
-- Store these two values in Vault via the Dashboard:
-- shoe_mart_automation_url : https://YOUR-PRODUCTION-DOMAIN/api/automation/run
-- shoe_mart_cron_secret : same 32+ character CRON_SECRET in the website server environment
-- Run once; scheduling this named job again updates it.
select cron.schedule(
  'shoe-mart-whatsapp-worker',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='shoe_mart_automation_url'),
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='shoe_mart_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
  $job$
);
-- To pause scheduling: select cron.unschedule('shoe-mart-whatsapp-worker');
-- To inspect: select kind,status,count(*) from public.sm_automation_jobs group by kind,status;
