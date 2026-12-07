-- Family Finance: Daily Expense Push Notification setup
-- Run this script in Supabase SQL Editor after the feature PR is merged.
-- The Edge Function secrets are configured separately in Supabase Dashboard.

-- Enable the scheduler and asynchronous HTTP extension.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Store one push subscription per browser/device.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Create a secret in Supabase Vault using the same random value as the
-- CRON_SECRET Edge Function secret. Do not put the value in GitHub.
-- Example:
-- select vault.create_secret('PASTE_THE_RANDOM_CRON_SECRET_HERE', 'family_finance_cron_secret');

-- Schedule 19:00 Cambodia time (UTC+7) = 12:00 UTC.
-- Run this only after the Edge Function and Vault secret are configured.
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

-- Verify the scheduled job:
-- select jobid, jobname, schedule, active from cron.job
-- where jobname = 'family-finance-daily-expense-push';
