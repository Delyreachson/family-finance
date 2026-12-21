create table if not exists public.loan_payment_success_notification_history (
  id uuid primary key default gen_random_uuid(),
  loan_type text not null check (loan_type in ('car', 'family')),
  loan_id uuid not null,
  installment_id uuid not null,
  installment_number integer not null,
  payment_date date not null,
  amount_due numeric not null check (amount_due >= 0),
  payment_status text not null default 'success' check (payment_status = 'success'),
  delivery_status text not null default 'processing'
    check (delivery_status in ('processing', 'sent', 'partial', 'failed', 'no_devices')),
  device_count integer not null default 0 check (device_count >= 0),
  sent_count integer not null default 0 check (sent_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  error_message text,
  created_at timestamptz not null default now(),
  constraint loan_payment_success_notification_once unique (loan_type, installment_id)
);

create index if not exists loan_payment_success_notification_created_idx
  on public.loan_payment_success_notification_history (created_at desc);

alter table public.loan_payment_success_notification_history enable row level security;
