-- Give each browser installation a stable, user-editable device identity.
-- Device identifiers are scoped to the authenticated family account and current Auth session.
create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon;
grant usage on schema private to authenticated;

create table if not exists private.security_device_registry (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id uuid not null,
  device_label text not null check (char_length(device_label) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists security_device_registry_user_device_idx
  on private.security_device_registry (user_id, device_id);

alter table private.security_device_registry enable row level security;
revoke all on table private.security_device_registry from public, anon, authenticated;

create or replace function private.register_security_device(p_device_id uuid, p_device_label text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private, public, auth
as $function$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_label text := left(btrim(coalesce(p_device_label, '')), 60);
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_device_id is null or v_session_id is null then
    raise exception 'Device or session identity is missing' using errcode = '22023';
  end if;
  if v_label = '' then
    raise exception 'Device label is required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from auth.sessions s
    where s.id = v_session_id and s.user_id = v_user_id
      and (s.not_after is null or s.not_after > now())
  ) then
    raise exception 'Active authenticated session not found' using errcode = '28000';
  end if;

  insert into private.security_device_registry (
    session_id, user_id, device_id, device_label, created_at, updated_at
  ) values (
    v_session_id, v_user_id, p_device_id, v_label, now(), now()
  )
  on conflict (session_id) do update
    set device_id = excluded.device_id,
        device_label = excluded.device_label,
        updated_at = now()
    where private.security_device_registry.user_id = excluded.user_id;
end;
$function$;

revoke all on function private.register_security_device(uuid, text) from public;
revoke all on function private.register_security_device(uuid, text) from anon;
grant execute on function private.register_security_device(uuid, text) to authenticated;

create or replace function public.register_security_device(p_device_id uuid, p_device_label text)
returns void
language sql
security invoker
set search_path = pg_catalog, private, public, auth
as $function$
  select private.register_security_device(p_device_id, p_device_label);
$function$;

revoke all on function public.register_security_device(uuid, text) from public;
revoke all on function public.register_security_device(uuid, text) from anon;
grant execute on function public.register_security_device(uuid, text) to authenticated;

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
        'device_id', d.device_id,
        'device_label', d.device_label,
        'aal', s.aal,
        'is_current', coalesce(s.id::text = (auth.jwt() ->> 'session_id'), false)
      )
      order by coalesce(s.refreshed_at, s.updated_at, s.created_at) desc
    ),
    '[]'::jsonb
  )
  into v_sessions
  from auth.sessions s
  left join private.security_device_registry d
    on d.session_id = s.id and d.user_id = s.user_id
  where s.user_id = v_user_id
    and (s.not_after is null or s.not_after > now());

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

  return jsonb_build_object('sessions', v_sessions, 'auth_events', v_events, 'generated_at', now());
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
