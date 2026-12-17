-- Add a separate daily push history type for the monthly remaining balance.
alter table public.notification_delivery_history
  add column if not exists balance_total numeric not null default 0;

alter table public.notification_delivery_history
  drop constraint if exists notification_delivery_history_type_check;

alter table public.notification_delivery_history
  add constraint notification_delivery_history_type_check
  check (notification_type = any (array['expense'::text, 'income'::text, 'test'::text, 'balance'::text]));

create index if not exists notification_delivery_history_balance_date_idx
  on public.notification_delivery_history (notification_date desc)
  where notification_type = 'balance';

-- 7:10 PM Cambodia time = 12:10 UTC. The existing 7:00 PM expense job is untouched.
select cron.unschedule(jobid)
from cron.job
where jobname = 'family-finance-daily-balance-push';

select cron.schedule(
  'family-finance-daily-balance-push',
  '10 12 * * *',
  $job$
    select net.http_post(
      url := 'https://ludrupofaaeqmqzvhvox.supabase.co/functions/v1/send-remaining-balance-notification',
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
