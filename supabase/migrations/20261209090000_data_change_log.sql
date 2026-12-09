-- Capture future changes to the four core family finance tables.
create table if not exists public.data_change_log (
 id bigint generated always as identity primary key,
 table_name text not null check(table_name in ('transactions','categories','savings_goals','savings_goal_contributions')),
 record_id uuid not null,
 action text not null check(action in ('INSERT','UPDATE','DELETE')),
 changed_by uuid,
 changed_at timestamptz not null default now(),
 old_data jsonb,
 new_data jsonb
);
create index if not exists data_change_log_changed_at_id_idx on public.data_change_log(changed_at desc,id desc);
alter table public.data_change_log enable row level security;
grant select on public.data_change_log to authenticated;
create policy "Family owner can view data change log" on public.data_change_log for select to authenticated using(auth.uid()='4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid);
create or replace function public.capture_data_change_log() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='INSERT' then insert into public.data_change_log(table_name,record_id,action,changed_by,new_data) values(tg_table_name,new.id,'INSERT',auth.uid(),to_jsonb(new)); return new;
 elsif tg_op='UPDATE' then insert into public.data_change_log(table_name,record_id,action,changed_by,old_data,new_data) values(tg_table_name,new.id,'UPDATE',auth.uid(),to_jsonb(old),to_jsonb(new)); return new;
 elsif tg_op='DELETE' then insert into public.data_change_log(table_name,record_id,action,changed_by,old_data) values(tg_table_name,old.id,'DELETE',auth.uid(),to_jsonb(old)); return old; end if;
 return null;
end; $$;
revoke all on function public.capture_data_change_log() from public;
drop trigger if exists data_change_log_transactions on public.transactions;
create trigger data_change_log_transactions after insert or update or delete on public.transactions for each row execute function public.capture_data_change_log();
drop trigger if exists data_change_log_categories on public.categories;
create trigger data_change_log_categories after insert or update or delete on public.categories for each row execute function public.capture_data_change_log();
drop trigger if exists data_change_log_savings_goals on public.savings_goals;
create trigger data_change_log_savings_goals after insert or update or delete on public.savings_goals for each row execute function public.capture_data_change_log();
drop trigger if exists data_change_log_savings_goal_contributions on public.savings_goal_contributions;
create trigger data_change_log_savings_goal_contributions after insert or update or delete on public.savings_goal_contributions for each row execute function public.capture_data_change_log();
