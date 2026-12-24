-- Independent House Construction module for Family Finance.
-- This migration adds only house-specific tables and extends the existing audit log.
-- It does not alter or migrate daily transactions or daily categories.

create table if not exists public.house_construction_categories (
  id uuid primary key default gen_random_uuid(),
  transaction_type text not null check (transaction_type in ('income','expense')),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  constraint house_construction_categories_type_name_key unique (transaction_type, name)
);

create table if not exists public.house_construction_transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_type text not null check (transaction_type in ('income','expense')),
  amount numeric(14,0) not null check (amount > 0),
  currency text not null default 'KHR' check (currency = 'KHR'),
  category text not null check (char_length(btrim(category)) between 1 and 80),
  description text,
  constraint house_construction_transactions_category_fkey
    foreign key (transaction_type, category)
    references public.house_construction_categories (transaction_type, name)
    on update cascade
    on delete restrict,
  transaction_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index if not exists house_construction_transactions_date_idx
  on public.house_construction_transactions (transaction_date desc, created_at desc);
create index if not exists house_construction_transactions_type_date_idx
  on public.house_construction_transactions (transaction_type, transaction_date desc);
create index if not exists house_construction_categories_type_name_idx
  on public.house_construction_categories (transaction_type, name);

revoke all on table public.house_construction_categories, public.house_construction_transactions from anon;
grant select, insert, update, delete
  on table public.house_construction_categories, public.house_construction_transactions to authenticated;

alter table public.house_construction_categories enable row level security;
alter table public.house_construction_transactions enable row level security;

drop policy if exists "Family owner manages house construction categories" on public.house_construction_categories;
create policy "Family owner manages house construction categories"
  on public.house_construction_categories
  for all to authenticated
  using ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid)
  with check ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);

drop policy if exists "Family owner manages house construction transactions" on public.house_construction_transactions;
create policy "Family owner manages house construction transactions"
  on public.house_construction_transactions
  for all to authenticated
  using ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid)
  with check ((select auth.uid()) = '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);

-- Keep the existing audit log intact while allowing the two new isolated tables.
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
    'debt_payments',
    'house_construction_categories',
    'house_construction_transactions'
  ));

drop trigger if exists data_change_log_house_construction_categories on public.house_construction_categories;
create trigger data_change_log_house_construction_categories
  after insert or update or delete on public.house_construction_categories
  for each row execute function private.capture_data_change_log();

drop trigger if exists data_change_log_house_construction_transactions on public.house_construction_transactions;
create trigger data_change_log_house_construction_transactions
  after insert or update or delete on public.house_construction_transactions
  for each row execute function private.capture_data_change_log();

comment on table public.house_construction_categories is
  'Independent income and expense categories used only by the House Construction module.';
comment on table public.house_construction_transactions is
  'Independent KHR income and expense records used only by the House Construction module. Not included in daily finance reports.';
