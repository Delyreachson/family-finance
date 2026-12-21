create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon;
grant usage on schema private to authenticated;

create or replace function private.get_security_monitor_data()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private, public, auth
as $function$
declare
  v_user_id uuid := auth.uid();
  v_sessions jsonb;
  v_events jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'created_at', s.created_at,
        'updated_at', s.updated_at,
        'refreshed_at', s.refreshed_at,
        'expires_at', s.not_after,
        'ip_address', case when s.ip is null then null else host(s.ip) end,
        'user_agent', s.user_agent,
        'aal', s.aal,
        'is_current', coalesce(s.id::text = (auth.jwt() ->> 'session_id'), false)
      )
      order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc
    ),
    '[]'::jsonb
  )
  into v_sessions
  from auth.sessions s
  where s.user_id = v_user_id
    and (s.not_after is null or s.not_after > now());

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'created_at', a.created_at,
        'action', a.payload ->> 'action',
        'ip_address', a.ip_address,
        'user_agent', coalesce(
          a.payload ->> 'user_agent',
          a.payload #>> '{traits,user_agent}'
        )
      )
      order by a.created_at desc
    ),
    '[]'::jsonb
  )
  into v_events
  from auth.audit_log_entries a
  where (
    a.payload ->> 'user_id' = v_user_id::text
    or a.payload ->> 'actor_id' = v_user_id::text
  )
  and a.payload ->> 'action' in (
    'login',
    'logout',
    'user_updated_password',
    'user_recovery_requested',
    'token_revoked'
  );

  return jsonb_build_object(
    'sessions', v_sessions,
    'auth_events', v_events,
    'generated_at', now()
  );
end;
$function$;

revoke all on function private.get_security_monitor_data() from public;
revoke all on function private.get_security_monitor_data() from anon;
grant execute on function private.get_security_monitor_data() to authenticated;

create or replace function public.get_security_monitor_data()
returns jsonb
language sql
security invoker
set search_path = pg_catalog, private, public, auth
as $function$
  select private.get_security_monitor_data();
$function$;

revoke all on function public.get_security_monitor_data() from public;
revoke all on function public.get_security_monitor_data() from anon;
grant execute on function public.get_security_monitor_data() to authenticated;
