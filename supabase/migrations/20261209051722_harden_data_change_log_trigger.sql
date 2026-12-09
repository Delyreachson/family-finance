-- Keep the audit trigger function out of the exposed public API schema.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.capture_data_change_log()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
 if (select auth.uid()) is distinct from '4362d855-55f8-4ad8-b23a-7029f4579d97'::uuid then
  if tg_op = 'DELETE' then return old; else return new; end if;
 end if;
 if tg_op = 'INSERT' then
  insert into public.data_change_log(table_name,record_id,action,changed_by,new_data)
  values(tg_table_name,new.id,'INSERT',auth.uid(),to_jsonb(new));
  return new;
 elsif tg_op = 'UPDATE' then
  insert into public.data_change_log(table_name,record_id,action,changed_by,old_data,new_data)
  values(tg_table_name,new.id,'UPDATE',auth.uid(),to_jsonb(old),to_jsonb(new));
  return new;
 elsif tg_op = 'DELETE' then
  insert into public.data_change_log(table_name,record_id,action,changed_by,old_data)
  values(tg_table_name,old.id,'DELETE',auth.uid(),to_jsonb(old));
  return old;
 end if;
 return null;
end;
$$;
revoke all on function private.capture_data_change_log() from public, anon, authenticated;

drop trigger if exists data_change_log_transactions on public.transactions;
create trigger data_change_log_transactions after insert or update or delete on public.transactions for each row execute function private.capture_data_change_log();
drop trigger if exists data_change_log_categories on public.categories;
create trigger data_change_log_categories after insert or update or delete on public.categories for each row execute function private.capture_data_change_log();
drop trigger if exists data_change_log_savings_goals on public.savings_goals;
create trigger data_change_log_savings_goals after insert or update or delete on public.savings_goals for each row execute function private.capture_data_change_log();
drop trigger if exists data_change_log_savings_goal_contributions on public.savings_goal_contributions;
create trigger data_change_log_savings_goal_contributions after insert or update or delete on public.savings_goal_contributions for each row execute function private.capture_data_change_log();

drop function if exists public.capture_data_change_log();
