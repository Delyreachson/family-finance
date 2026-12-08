create table if not exists public.pending_income_notifications (
  id bigint generated always as identity primary key,
  transaction_id uuid not null unique,
  amount numeric(14,2) not null,
  category text not null,
  transaction_date date not null,
  scheduled_at timestamptz not null default (now() + interval '5 minutes'),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

alter table public.pending_income_notifications enable row level security;

create or replace function public.enqueue_income_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.transaction_type = 'income' then
    insert into public.pending_income_notifications
      (transaction_id, amount, category, transaction_date)
    values (new.id, new.amount, coalesce(nullif(trim(new.category), ''), 'មិនបានកំណត់'), new.transaction_date)
    on conflict (transaction_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists transactions_enqueue_income_notification on public.transactions;
create trigger transactions_enqueue_income_notification
after insert on public.transactions
for each row execute function public.enqueue_income_notification();

create or replace function public.claim_due_income_notifications(batch_size integer default 50)
returns setof public.pending_income_notifications
language sql
security definer
set search_path = public
as $$
  update public.pending_income_notifications p
  set status = 'processing', attempts = attempts + 1
  where p.id in (
    select id
    from public.pending_income_notifications
    where status = 'pending' and scheduled_at <= now()
    order by scheduled_at, id
    for update skip locked
    limit greatest(1, least(batch_size, 100))
  )
  returning p.*;
$$;

revoke all on function public.claim_due_income_notifications(integer) from public, anon, authenticated;
grant execute on function public.claim_due_income_notifications(integer) to service_role;

select cron.schedule(
  'family-finance-income-push-every-minute',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://ludrupofaaeqmqzvhvox.supabase.co/functions/v1/send-income-notification',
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
