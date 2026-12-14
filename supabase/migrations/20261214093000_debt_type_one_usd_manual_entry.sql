-- Family Finance: Debt type 1 (USD) manual-entry foundation.
-- Kept separate from KHR household finance and the original principal-only debt tables.

create table if not exists public.debt_type_one_loans (
  id uuid primary key default gen_random_uuid(),
  person_name text not null check (char_length(btrim(person_name)) between 1 and 120),
  phone_number text,
  account_number text,
  interest_rate numeric(7,4) not null default 0 check (interest_rate >= 0 and interest_rate <= 100),
  loan_term_months integer not null check (loan_term_months > 0 and loan_term_months <= 600),
  principal_amount numeric(14,2) not null check (principal_amount > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  loan_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.debt_type_one_installments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.debt_type_one_loans(id) on delete cascade,
  installment_number integer not null check (installment_number > 0),
  payment_date date not null,
  total_due numeric(14,2) not null default 0 check (total_due >= 0),
  service_fee_due numeric(14,2) not null default 0 check (service_fee_due >= 0),
  interest_due numeric(14,2) not null default 0 check (interest_due >= 0),
  principal_due numeric(14,2) not null default 0 check (principal_due >= 0),
  principal_outstanding numeric(14,2) not null default 0 check (principal_outstanding >= 0),
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'success')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint debt_type_one_installment_number_unique unique (loan_id, installment_number)
);

create index if not exists idx_debt_type_one_loans_loan_date
  on public.debt_type_one_loans (loan_date desc, created_at desc);
create index if not exists idx_debt_type_one_installments_loan_date
  on public.debt_type_one_installments (loan_id, payment_date, installment_number);

revoke all on table public.debt_type_one_loans, public.debt_type_one_installments from anon;
grant select, insert, update, delete
  on table public.debt_type_one_loans, public.debt_type_one_installments to authenticated;

alter table public.debt_type_one_loans enable row level security;
alter table public.debt_type_one_installments enable row level security;

drop policy if exists "Family owner manages debt type one loans" on public.debt_type_one_loans;
create policy "Family owner manages debt type one loans"
  on public.debt_type_one_loans for all to authenticated
  using ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid)
  with check ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);

drop policy if exists "Family owner manages debt type one installments" on public.debt_type_one_installments;
create policy "Family owner manages debt type one installments"
  on public.debt_type_one_installments for all to authenticated
  using (
    (select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid
    and exists (select 1 from public.debt_type_one_loans l where l.id = loan_id)
  )
  with check (
    (select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid
    and exists (select 1 from public.debt_type_one_loans l where l.id = loan_id)
  );
