-- Family Finance: Daily Expense Push Notification setup
-- Run this script in Supabase SQL Editor after the feature PR is merged.
-- The Edge Function secrets are configured separately in Supabase Dashboard.

-- Enable the scheduler and asynchronous HTTP extension.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

-- Store one push subscription per browser/device.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions add column if not exists device_id uuid;

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions(user_id);

create index if not exists push_subscriptions_device_id_idx
  on public.push_subscriptions(device_id) where device_id is not null;

alter table public.push_subscriptions enable row level security;

grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- IMPORTANT: The scheduled job is intentionally kept in a separate file.
-- Run supabase/setup/schedule-daily-expense-push.sql only AFTER
-- the Edge Function secrets and matching Vault secret have been configured.
