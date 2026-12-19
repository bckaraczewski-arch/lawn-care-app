-- Run once in the SQL Editor AFTER deploying the send-messages Edge Function.
-- Replace the two placeholders first.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('send-client-messages') where exists (select 1 from cron.job where jobname = 'send-client-messages');
select cron.schedule(
  'send-client-messages',
  '*/5 * * * *',  -- every 5 minutes
  $$
  select net.http_post(
    url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/send-messages',
    headers := jsonb_build_object('Authorization', 'Bearer YOUR-CRON-SECRET', 'Content-Type', 'application/json'),
    body := '{}'::jsonb
  );
  $$
);
