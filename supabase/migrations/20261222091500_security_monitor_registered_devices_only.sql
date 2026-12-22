-- Show one row per registered physical/browser installation in Advanced Security Monitor.
-- Historical Auth sessions without a registered device identity are intentionally excluded
-- from the device list, but remain represented in the active session count and Auth history.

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
  v_active_session_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select count(*)::integer
  into v_active_session_count
  from auth.sessions s
  where s.user_id = v_user_id
    and (s.not_after is null or s.not_after > now());

  with registered_device_sessions as (
    select
      s.id,
      s.created_at,
      s.updated_at,
      s.refreshed_at,
      s.not_after,
      s.ip,
      s.user_agent,
      s.aal,
      d.device_id,
      d.device_label,
      coalesce(s.id::text = (auth.jwt() ->> 'session_id'), false) as session_is_current,
      row_number() over (
        partition by d.device_id
        order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc, s.id desc
      ) as device_session_rank,
      bool_or(coalesce(s.id::text = (auth.jwt() ->> 'session_id'), false)) over (
        partition by d.device_id
      ) as device_is_current
    from auth.sessions s
    join private.security_device_registry d
      on d.session_id = s.id
     and d.user_id = s.user_id
    where s.user_id = v_user_id
      and d.device_id is not null
      and (s.not_after is null or s.not_after > now())
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'created_at', created_at,
        'updated_at', updated_at,
        'refreshed_at', refreshed_at,
        'expires_at', not_after,
        'ip_address', case when ip is null then null else host(ip) end,
        'user_agent', user_agent,
        'device_id', device_id,
        'device_label', device_label,
        'aal', aal,
        'is_current', device_is_current
      )
      order by coalesce(refreshed_at, updated_at, created_at) desc
    ),
    '[]'::jsonb
  )
  into v_sessions
  from registered_device_sessions
  where device_session_rank = 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'created_at', a.created_at,
        'action', a.payload ->> 'action',
        'ip_address', a.ip_address,
        'user_agent', coalesce(a.payload ->> 'user_agent', a.payload #>> '{traits,user_agent}')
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
    'login', 'logout', 'user_updated_password', 'user_recovery_requested', 'token_revoked'
  );

  return jsonb_build_object(
    'sessions', v_sessions,
    'active_session_count', v_active_session_count,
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
