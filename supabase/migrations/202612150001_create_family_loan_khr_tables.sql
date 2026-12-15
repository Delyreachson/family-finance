
-- FAMILY LOAN: separate KHR-only borrower and installment records.
create table if not exists public.family_loans (
  id uuid primary key default gen_random_uuid(),
  person_name text not null check (char_length(btrim(person_name)) between 1 and 120),
  phone_number text,
  account_number text,
  principal_amount numeric(18,2) not null check (principal_amount > 0),
  loan_term_months integer not null check (loan_term_months > 0 and loan_term_months <= 600),
  loan_term_years numeric(8,2) not null check (loan_term_years > 0 and loan_term_years <= 50),
  interest_rate numeric(8,4) not null default 0 check (interest_rate >= 0 and interest_rate <= 100),
  loan_date date not null default current_date,
  loan_end_date date,
  loan_identifier text not null unique,
  currency text not null default 'KHR' check (currency = 'KHR'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.family_loan_installments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.family_loans(id) on delete cascade,
  installment_number integer not null check (installment_number > 0),
  payment_date date not null,
  principal_due numeric(18,2) not null default 0 check (principal_due >= 0),
  interest_due numeric(18,2) not null default 0 check (interest_due >= 0),
  payment_status text not null default 'pending' check (payment_status in ('pending','success')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (loan_id, installment_number)
);
alter table public.family_loans enable row level security;
alter table public.family_loan_installments enable row level security;
create policy "Family owner manages family loans" on public.family_loans for all to authenticated
using (auth.uid() = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid)
with check (auth.uid() = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);
create policy "Family owner manages family loan installments" on public.family_loan_installments for all to authenticated
using (auth.uid() = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid and exists (select 1 from public.family_loans l where l.id = family_loan_installments.loan_id))
with check (auth.uid() = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid and exists (select 1 from public.family_loans l where l.id = family_loan_installments.loan_id));
create index if not exists family_loan_installments_loan_date_idx on public.family_loan_installments (loan_id, payment_date, installment_number);
