-- Run only after configuring:
-- 1) Edge Function secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
-- 2) The matching CRON_SECRET in Supabase Vault as family_finance_cron_secret.
-- This schedule sends at 7:00 PM Cambodia time (UTC+7 = 12:00 UTC).

select cron.unschedule(jobid)
from cron.job
where jobname = 'family-finance-daily-expense-push';

select cron.schedule(
  'family-finance-daily-expense-push',
  '0 12 * * *',
  $job$
    select net.http_post(
      url := 'https://ludrupofaaeqmqzvhvox.supabase.co/functions/v1/send-daily-expense-notification',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'family_finance_cron_secret'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $job$
);

-- Verify:
-- select jobid, jobname, schedule, active
-- from cron.job
-- where jobname = 'family-finance-daily-expense-push';
