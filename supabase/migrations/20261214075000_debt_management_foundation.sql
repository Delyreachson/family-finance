-- Family Finance: Debt Management foundation (Phase 1)
-- Adds debt records, repayment history, owner-only access, and audit logging.
-- No existing finance records are modified.

create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  person_name text not null
    check (char_length(btrim(person_name)) between 1 and 120),
  debt_type text not null
    check (debt_type in ('borrowed', 'lent')),
  principal_amount numeric(14, 0) not null
    check (principal_amount > 0),
  currency text not null default 'KHR'
    check (currency = 'KHR'),
  debt_date date not null default current_date,
  due_date date not null,
  description text,
  status text not null default 'pending'
    check (status in ('pending', 'partial', 'paid')),
  archived_at timestamptz,
  archived_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint debts_due_date_check check (due_date >= debt_date),
  constraint debts_archive_paid_check check (archived_at is null or status = 'paid')
);

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null
    references public.debts(id) on delete cascade,
  payment_amount numeric(14, 0) not null
    check (payment_amount > 0),
  payment_date date not null default current_date,
  description text,
  created_at timestamptz not null default now()
);

create index if not exists idx_debts_active_type_due_date
  on public.debts (debt_type, due_date)
  where archived_at is null;

create index if not exists idx_debts_status_due_date
  on public.debts (status, due_date)
  where archived_at is null;

create index if not exists idx_debt_payments_debt_id
  on public.debt_payments (debt_id);

create index if not exists idx_debt_payments_payment_date
  on public.debt_payments (payment_date desc);

-- New public tables must be explicitly exposed to the authenticated Data API role.
-- RLS below restricts every operation to the existing Family Finance owner.
revoke all on table public.debts, public.debt_payments from anon;
grant select, insert, update, delete
  on table public.debts, public.debt_payments to authenticated;

alter table public.debts enable row level security;
alter table public.debt_payments enable row level security;

drop policy if exists "Family owner manages debts" on public.debts;
create policy "Family owner manages debts"
  on public.debts
  for all
  to authenticated
  using ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid)
  with check ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);

drop policy if exists "Family owner manages debt payments" on public.debt_payments;
create policy "Family owner manages debt payments"
  on public.debt_payments
  for all
  to authenticated
  using ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid)
  with check ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);

-- Keep repayment totals consistent and prevent overpayment, including concurrent inserts.
create or replace function private.validate_debt_payment()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_principal numeric(14, 0);
  v_archived_at timestamptz;
  v_existing_total numeric(14, 0);
begin
  if tg_op = 'DELETE' then
    select d.archived_at
      into v_archived_at
      from public.debts d
      where d.id = old.debt_id
      for update;

    -- A missing parent is expected during ON DELETE CASCADE.
    if found and v_archived_at is not null then
      raise exception 'Payments for an archived debt cannot be changed.'
        using errcode = '23514';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and new.debt_id is distinct from old.debt_id then
    raise exception 'A payment cannot be moved to another debt.'
      using errcode = '23514';
  end if;

  select d.principal_amount, d.archived_at
    into v_principal, v_archived_at
    from public.debts d
    where d.id = new.debt_id
    for update;

  if not found then
    raise exception 'The selected debt does not exist.'
      using errcode = '23503';
  end if;

  if v_archived_at is not null then
    raise exception 'Payments for an archived debt cannot be changed.'
      using errcode = '23514';
  end if;

  select coalesce(sum(p.payment_amount), 0)
    into v_existing_total
    from public.debt_payments p
    where p.debt_id = new.debt_id
      and p.id is distinct from new.id;

  if v_existing_total + new.payment_amount > v_principal then
    raise exception 'Payment exceeds the remaining debt balance.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create or replace function private.refresh_debt_payment_status()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_debt_id uuid;
begin
  if tg_op = 'DELETE' then
    v_debt_id := old.debt_id;
  else
    v_debt_id := new.debt_id;
  end if;

  -- The debt may no longer exist during a cascading delete.
  update public.debts
    set updated_at = now()
    where id = v_debt_id;

  return null;
end;
$$;

create or replace function private.sync_debt_status()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_paid_total numeric(14, 0);
begin
  select coalesce(sum(p.payment_amount), 0)
    into v_paid_total
    from public.debt_payments p
    where p.debt_id = old.id;

  if new.principal_amount < v_paid_total then
    raise exception 'Principal amount cannot be lower than the amount already repaid.'
      using errcode = '23514';
  end if;

  new.status := case
    when v_paid_total >= new.principal_amount then 'paid'
    when v_paid_total > 0 then 'partial'
    else 'pending'
  end;

  new.updated_at := now();

  if old.archived_at is null and new.archived_at is not null then
    new.archived_by := (select auth.uid());
  elsif new.archived_at is null then
    new.archived_by := null;
  end if;

  return new;
end;
$$;

drop trigger if exists debt_payments_validate on public.debt_payments;
create trigger debt_payments_validate
  before insert or update or delete on public.debt_payments
  for each row execute function private.validate_debt_payment();

drop trigger if exists debt_payments_refresh_status on public.debt_payments;
create trigger debt_payments_refresh_status
  after insert or update or delete on public.debt_payments
  for each row execute function private.refresh_debt_payment_status();

drop trigger if exists debts_sync_status on public.debts;
create trigger debts_sync_status
  before update on public.debts
  for each row execute function private.sync_debt_status();

-- Extend the existing audit log to include debt records and repayment history.
alter table public.data_change_log
  drop constraint if exists data_change_log_table_name_check;

alter table public.data_change_log
  add constraint data_change_log_table_name_check
  check (table_name in (
    'transactions',
    'categories',
    'savings_goals',
    'savings_goal_contributions',
    'debts',
    'debt_payments'
  ));

drop trigger if exists data_change_log_debts on public.debts;
create trigger data_change_log_debts
  after insert or update or delete on public.debts
  for each row execute function private.capture_data_change_log();

drop trigger if exists data_change_log_debt_payments on public.debt_payments;
create trigger data_change_log_debt_payments
  after insert or update or delete on public.debt_payments
  for each row execute function private.capture_data_change_log();

comment on table public.debts is
  'Family Finance debt records. KHR only; interest is not supported. Overdue is derived when due_date is before the current date and status is not paid.';
comment on table public.debt_payments is
  'Repayment history for debts. Payments are validated against the principal amount and cannot exceed the remaining balance.';
comment on column public.debts.archived_at is
  'Set only for fully repaid debts; archived records remain available for historical review.';
