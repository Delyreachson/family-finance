-- Index the loan foreign key used by reminder-history lookups.
create index if not exists car_loan_payment_reminder_history_loan_id_idx
  on public.car_loan_payment_reminder_history (loan_id);
