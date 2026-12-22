-- Link each push endpoint to the stable device identity used by Advanced Security Monitor.
-- Existing subscription rows are preserved. Each browser attaches its device_id when it next syncs.
alter table public.push_subscriptions
  add column if not exists device_id uuid;

create index if not exists push_subscriptions_device_id_idx
  on public.push_subscriptions (device_id)
  where device_id is not null;
