-- FAMILY LOAN PAYMENT REMINDER for the three KEAN CHANRITHY KHR loans.
-- Installment schedules remain authoritative; this migration does not change loan or payment data.

create table if not exists public.family_loan_payment_reminder_history (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid references public.family_loans(id) on delete set null,
  installment_id uuid references public.family_loan_installments(id) on delete set null,
  loan_principal numeric(14,2) not null check (loan_principal >= 0),
  installment_number integer not null,
  reminder_date date not null,
  payment_date date not null,
  amount_due numeric(14,2) not null check (amount_due >= 0),
  status text not null check (status in ('sent', 'partial', 'failed', 'no_devices')),
  device_count integer not null default 0 check (device_count >= 0),
  sent_count integer not null default 0 check (sent_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  created_at timestamptz not null default now(),
  constraint family_loan_payment_reminder_once_per_installment
    unique (installment_id, payment_date)
);

create index if not exists family_loan_payment_reminder_history_date_idx
  on public.family_loan_payment_reminder_history (reminder_date desc, created_at desc);
create index if not exists family_loan_payment_reminder_history_loan_id_idx
  on public.family_loan_payment_reminder_history (loan_id);

revoke all on table public.family_loan_payment_reminder_history from anon;
grant select on table public.family_loan_payment_reminder_history to authenticated;
alter table public.family_loan_payment_reminder_history enable row level security;

drop policy if exists "Family owner reads family loan reminder history"
  on public.family_loan_payment_reminder_history;
create policy "Family owner reads family loan reminder history"
  on public.family_loan_payment_reminder_history
  for select
  to authenticated
  using ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);

-- 8:00 AM Cambodia time = 01:00 UTC. This is independent of all existing notification schedules.
select cron.unschedule(jobid)
from cron.job
where jobname = 'family-finance-family-loan-payment-reminder';

select cron.schedule(
  'family-finance-family-loan-payment-reminder',
  '0 1 * * *',
  $job$
    select net.http_post(
      url := 'https://ludrupofaaeqmqzvhvox.supabase.co/functions/v1/send-family-loan-payment-reminder',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'family_finance_cron_secret'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    );
  $job$
);
