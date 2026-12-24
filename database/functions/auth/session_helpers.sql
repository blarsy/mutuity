drop function if exists app_private.find_login_candidate(text);
drop function if exists app_private.find_account_session(text);

create or replace function app_private.find_login_candidate(p_identifier text)
returns table (
  account_id uuid,
  display_name text,
  external_subject text,
  avatar_url text,
  password_hash text,
  role_name text,
  email_verified_at timestamptz,
  preferred_language text
)
language sql
stable
as $$
  select
    a.id,
    a.display_name,
    a.external_subject,
    a.avatar_url,
    c.password_hash,
    a.role_name,
    c.email_verified_at,
    a.preferred_language
  from app_private.account_credential c
  join app_public.account a on a.id = c.account_id
  where lower(c.login_identifier) = lower(p_identifier)
    and c.is_active = true
  limit 1
$$;

create or replace function app_private.find_account_session(p_session_token_hash text)
returns table (
  session_id uuid,
  account_id uuid,
  role_name text,
  expires_at timestamptz,
  display_name text,
  external_subject text,
  avatar_url text,
  email_verified_at timestamptz,
  preferred_language text
)
language sql
stable
as $$
  select
    s.id,
    s.account_id,
    s.role_name,
    s.expires_at,
    a.display_name,
    a.external_subject,
    a.avatar_url,
    a.activation_verified_at as email_verified_at,
    a.preferred_language
  from app_private.account_session s
  join app_public.account a on a.id = s.account_id
  where s.session_token_hash = p_session_token_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and a.external_subject not like 'deleted-%'
  limit 1
$$;

create or replace function app_private.touch_account_session(p_session_token_hash text)
returns void
language sql
as $$
  update app_private.account_session
  set last_seen_at = now()
  where session_token_hash = p_session_token_hash
    and revoked_at is null
$$;

create or replace function app_private.create_account_session(
  p_account_id uuid,
  p_role_name text,
  p_session_token_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
as $$
declare
  v_account app_public.account%rowtype;
  v_session_id uuid;
begin
  -- Deletion holds FOR UPDATE through revocation. Read the subject and role
  -- only after acquiring a conflicting lock and keep it through insertion.
  select a.* into v_account
  from app_public.account a
  where a.id = p_account_id
  for share;

  if not found then
    return null;
  end if;
  if v_account.external_subject like 'deleted-%' then
    raise exception 'Account is unavailable';
  end if;

  insert into app_private.account_session (account_id, role_name, session_token_hash, expires_at)
  values (v_account.id, v_account.role_name, p_session_token_hash, p_expires_at)
  returning id into v_session_id;
  return v_session_id;
end;
$$;

create or replace function app_private.revoke_account_session(p_session_token_hash text)
returns void
language sql
as $$
  update app_private.account_session
  set revoked_at = coalesce(revoked_at, now())
  where session_token_hash = p_session_token_hash
$$;

create or replace function app_private.revoke_account_sessions_on_role_change()
returns trigger
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
begin
  if old.role_name is distinct from new.role_name then
    update app_private.account_session
    set revoked_at = coalesce(revoked_at, now())
    where account_id = new.id
      and revoked_at is null;
  end if;

  return new;
end;
$$;

revoke all on function app_private.find_login_candidate(text) from public;
revoke all on function app_private.find_account_session(text) from public;
revoke all on function app_private.touch_account_session(text) from public;
revoke all on function app_private.create_account_session(uuid, text, text, timestamptz) from public;
revoke all on function app_private.revoke_account_session(text) from public;
revoke all on function app_private.revoke_account_sessions_on_role_change() from public;
