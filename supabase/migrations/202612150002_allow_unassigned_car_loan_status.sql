-- Allow CAR LOAN installment status to remain unassigned until the user fills it in.
ALTER TABLE public.debt_type_one_installments
  ALTER COLUMN payment_status SET DEFAULT '';

ALTER TABLE public.debt_type_one_installments
  DROP CONSTRAINT IF EXISTS debt_type_one_installments_payment_status_check;

ALTER TABLE public.debt_type_one_installments
  ADD CONSTRAINT debt_type_one_installments_payment_status_check
  CHECK (payment_status = ANY (ARRAY[''::text, 'pending'::text, 'success'::text]));
