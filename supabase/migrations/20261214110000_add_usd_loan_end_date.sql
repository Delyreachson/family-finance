-- Add an optional, manually entered loan end date for USD Debt Type 1.
alter table public.debt_type_one_loans
  add column if not exists loan_end_date date;

comment on column public.debt_type_one_loans.loan_end_date
  is 'Optional manually entered end date for the USD loan; no automatic date calculation.';
