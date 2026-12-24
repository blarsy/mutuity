begin;

-- Serialize session issuance with account deletion's FOR UPDATE lock.
create or replace function app_private.create_account_session(
  p_account_id uuid, p_role_name text, p_session_token_hash text, p_expires_at timestamptz
) returns uuid language plpgsql
as $$
declare
  v_account app_public.account%rowtype;
  v_session_id uuid;
begin
  select a.* into v_account from app_public.account a
  where a.id = p_account_id for share;
  if not found then return null; end if;
  if v_account.external_subject like 'deleted-%' then
    raise exception 'Account is unavailable';
  end if;
  insert into app_private.account_session (account_id, role_name, session_token_hash, expires_at)
  values (v_account.id, v_account.role_name, p_session_token_hash, p_expires_at)
  returning id into v_session_id;
  return v_session_id;
end;
$$;

-- Defense in depth for any legacy unrevoked sessions on deleted accounts.
create or replace function app_private.find_account_session(p_session_token_hash text)
returns table (
  session_id uuid, account_id uuid, role_name text, expires_at timestamptz,
  display_name text, external_subject text, avatar_url text,
  email_verified_at timestamptz, preferred_language text
)
language sql stable
as $$
  select s.id, s.account_id, s.role_name, s.expires_at, a.display_name,
    a.external_subject, a.avatar_url, a.activation_verified_at as email_verified_at,
    a.preferred_language
  from app_private.account_session s
  join app_public.account a on a.id = s.account_id
  where s.session_token_hash = p_session_token_hash
    and s.revoked_at is null
    and s.expires_at > now()
    and a.external_subject not like 'deleted-%'
  limit 1;
$$;

alter table app_public.need add column if not exists expiry_processed_at timestamptz;
comment on column app_public.need.expiry_processed_at is E'@omit\nInternal expiry-worker checkpoint; not a deletion timestamp.';

create or replace function app_private.account_not_deleted(p_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, app_public
as $$
  select exists (select 1 from app_public.account a
    where a.id = p_id and a.external_subject not like 'deleted-%');
$$;
revoke all on function app_private.account_not_deleted(uuid) from public;
grant execute on function app_private.account_not_deleted(uuid) to anonymous, identified_account, admin;

create or replace function app_private.chat_listing_visible(
  p_kind app_public.chat_context_kind, p_id uuid, p_viewer uuid
) returns boolean language sql stable security definer
set search_path = pg_catalog, app_public, app_private
as $$
  select case p_kind
    when 'need' then exists (
      select 1 from app_public.need n where n.id = p_id
        and app_private.account_not_deleted(n.creator_account_id)
        and (n.creator_account_id = p_viewer or
          (n.is_active and app_private.is_account_email_verified(n.creator_account_id)))
    )
    when 'resource' then exists (
      select 1 from app_public.resource r where r.id = p_id
        and app_private.account_not_deleted(r.creator_account_id)
        and (r.creator_account_id = p_viewer or
          (r.is_active and coalesce(r.expires_at > now(), true)
            and app_private.is_account_email_verified(r.creator_account_id)))
    )
    else false
  end;
$$;
revoke all on function app_private.chat_listing_visible(app_public.chat_context_kind,uuid,uuid) from public, anonymous, identified_account, admin;

create or replace function app_public.public_account_state(p_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, app_public, app_private
as $$
  select case
    when a.external_subject like 'deleted-%' then 'DELETED'
    when app_private.is_account_email_verified(a.id) then 'ACTIVE'
    else null
  end
  from app_public.account a where a.id = p_id;
$$;

create or replace function app_public.public_listing_state(p_kind text, p_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, app_public, app_private
as $$
  -- State is viewer-aware, not an authorization check: admins may read rows
  -- that are UNAVAILABLE here. Deleted creators always take precedence.
  select coalesce((
    select case
      when a.external_subject like 'deleted-%' then 'UNAVAILABLE'
      when l.creator_account_id = app_private.current_account_id() then
        case when l.is_active then 'ACTIVE' else 'DELETED' end
      when not app_private.is_account_email_verified(a.id) then 'UNAVAILABLE'
      when not l.is_active then 'DELETED'
      when l.expired then 'UNAVAILABLE'
      else 'ACTIVE'
    end
    from (
      select n.creator_account_id, n.is_active, false as expired from app_public.need n
      where p_kind = 'need' and n.id = p_id
      union all
      select r.creator_account_id, r.is_active, coalesce(r.expires_at <= now(), false)
      from app_public.resource r where p_kind = 'resource' and r.id = p_id
    ) l
    join app_public.account a on a.id = l.creator_account_id
  ), 'UNAVAILABLE');
$$;
revoke all on function app_public.public_account_state(uuid), app_public.public_listing_state(text,uuid) from public;
grant execute on function app_public.public_account_state(uuid), app_public.public_listing_state(text,uuid)
  to anonymous, identified_account, admin;
comment on function app_public.public_account_state(uuid) is '@name publicAccountState';
comment on function app_public.public_listing_state(text,uuid) is '@name publicListingState';

drop policy if exists account_hide_deleted on app_public.account;
create policy account_hide_deleted on app_public.account as restrictive for select
  using (external_subject not like 'deleted-%' or app_private.is_admin());
drop policy if exists need_hide_deleted_creator on app_public.need;
create policy need_hide_deleted_creator on app_public.need as restrictive for select
  using (app_private.account_not_deleted(creator_account_id) or app_private.is_admin());
drop policy if exists resource_hide_deleted_creator on app_public.resource;
create policy resource_hide_deleted_creator on app_public.resource as restrictive for select
  using (app_private.account_not_deleted(creator_account_id) or app_private.is_admin());

-- Computed fields must not bypass resource/category-assignment RLS when a
-- caller constructs a resource composite containing an arbitrary id.
alter function app_public.resource_category_labels(app_public.resource) security invoker;

create or replace function app_private.guard_active_listing_creator()
returns trigger language plpgsql security definer
set search_path = pg_catalog, app_public
as $$
declare v_subject text;
begin
  if new.is_active then
    select a.external_subject into v_subject from app_public.account a
    where a.id = new.creator_account_id for share;
    if v_subject is null or v_subject like 'deleted-%' then
      raise exception 'Active listing requires a nondeleted creator';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_active_listing_creator() from public;
drop trigger if exists guard_active_listing_creator on app_public.need;
create trigger guard_active_listing_creator before insert or update of is_active, creator_account_id on app_public.need
  for each row execute function app_private.guard_active_listing_creator();
drop trigger if exists guard_active_listing_creator on app_public.resource;
create trigger guard_active_listing_creator before insert or update of is_active, creator_account_id on app_public.resource
  for each row execute function app_private.guard_active_listing_creator();

create or replace function app_private.guard_deleted_creator_listing_update()
returns trigger language plpgsql security definer
set search_path = pg_catalog, app_public, app_private
as $$
begin
  if app_private.current_account_id() is not null and not app_private.is_admin()
    and not app_private.account_not_deleted(old.creator_account_id) then
    raise exception 'Listing is unavailable';
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_deleted_creator_listing_update() from public;
drop trigger if exists guard_deleted_creator_listing_update on app_public.need;
create trigger guard_deleted_creator_listing_update before update on app_public.need
  for each row execute function app_private.guard_deleted_creator_listing_update();
drop trigger if exists guard_deleted_creator_listing_update on app_public.resource;
create trigger guard_deleted_creator_listing_update before update on app_public.resource
  for each row execute function app_private.guard_deleted_creator_listing_update();

create or replace function app_private.guard_need_expiry_checkpoint()
returns trigger language plpgsql
set search_path = pg_catalog
as $$
begin
  if current_user in ('anonymous', 'identified_account', 'admin') then
    if (tg_op = 'INSERT' and new.expiry_processed_at is not null)
      or (tg_op = 'UPDATE' and new.expiry_processed_at is distinct from old.expiry_processed_at) then
      raise exception 'Expiry checkpoint is managed by the server';
    end if;
  end if;
  if tg_op = 'UPDATE' and (
    new.expires_at is distinct from old.expires_at
    or (not old.is_active and new.is_active)
  ) then
    new.expiry_processed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function app_private.guard_need_expiry_checkpoint() from public;
drop trigger if exists guard_need_expiry_checkpoint on app_public.need;
create trigger guard_need_expiry_checkpoint before insert or update on app_public.need
  for each row execute function app_private.guard_need_expiry_checkpoint();

-- Canonical source: database/functions/claim/claim_need.sql. Lock the listing
-- before touching claims, matching deactivation, account deletion and expiry.
create or replace function app_public.claim_need(
  need_id uuid,
  message text default null
)
returns app_public.need_claim
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_creator_account_id uuid;
  v_need app_public.need;
  v_claim app_public.need_claim;
  v_claimer_display_name text;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  -- Account deletion locks the creator first, then its listings. Claim
  -- notifications also reference that account, so take the same order.
  select creator_account_id into v_creator_account_id
  from app_public.need
  where id = claim_need.need_id;

  if not found then
    raise exception using message = 'Need not found';
  end if;

  perform 1 from app_public.account where id = v_creator_account_id for key share;

  select *
  into v_need
  from app_public.need
  where id = claim_need.need_id
  for update;

  if not found then
    raise exception using message = 'Need not found';
  end if;

  -- Do not proceed under the wrong account lock if ownership changed while
  -- waiting; the caller can retry against the new owner.
  if v_need.creator_account_id <> v_creator_account_id then
    raise exception using message = 'Need is no longer active';
  end if;

  -- The listing lock precedes claim locks in deactivation, deletion and expiry.
  -- Check wall-clock time after acquiring it, not the transaction start time.
  if not v_need.is_active or (v_need.expires_at is not null and v_need.expires_at <= clock_timestamp()) then
    raise exception using message = 'Need is no longer active';
  end if;

  insert into app_public.need_claim (
    need_id,
    claimer_account_id,
    message,
    status
  )
  values (
    claim_need.need_id,
    v_account_id,
    nullif(btrim(claim_need.message), ''),
    'open'
  )
  on conflict on constraint need_claim_unique_per_account do update
  set message = excluded.message,
      status = case
        when app_public.need_claim.status in ('declined', 'withdrawn', 'expired') then 'open'::app_public.need_claim_status
        else app_public.need_claim.status
      end,
      updated_at = now()
  returning * into v_claim;

  select coalesce(display_name, external_subject)
  into v_claimer_display_name
  from app_public.account
  where id = v_account_id;

  perform app_private.create_need_claim_notification(
    v_need.creator_account_id,
    v_claim.id,
    'claim_created',
    jsonb_build_object(
      'needId', v_need.id,
      'needName', v_need.title,
      'claimerAccountId', v_account_id,
      'claimerDisplayName', coalesce(v_claimer_display_name, v_account_id::text),
      'status', v_claim.status
    )
  );

  return v_claim;
end;
$$;

comment on function app_public.claim_need(uuid, text) is '@name claimNeed';

create or replace function app_private.on_need_deactivated()
returns trigger language plpgsql security definer
set search_path = pg_catalog, app_public, app_private
as $$
begin
  if old.is_active and not new.is_active then
    perform app_private.decline_open_claims_on_need(new.id, 'need_deactivated');
  end if;
  return new;
end;
$$;

create or replace function app_private.expire_overdue_needs_and_claims()
returns table (expired_need_count integer, expired_claim_count integer)
language plpgsql security definer
set search_path = pg_catalog, app_public, app_private
as $$
declare v_need record; v_needs integer := 0; v_claims integer := 0;
begin
  for v_need in
    update app_public.need set expiry_processed_at = now()
    where is_active and expires_at is not null and expires_at <= now()
      and expiry_processed_at is null
    returning id
  loop
    v_needs := v_needs + 1;
    v_claims := v_claims + app_private.decline_open_claims_on_need(v_need.id, 'need_expired');
  end loop;
  return query select v_needs, v_claims;
end;
$$;
revoke all on function app_private.expire_overdue_needs_and_claims(),
  app_private.decline_open_claims_on_need(uuid,text) from public, anonymous, identified_account, admin;

create or replace function app_public.delete_my_account()
returns boolean language plpgsql security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_deleted_subject text;
begin
  v_account_id := app_private.current_account_id();
  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;
  perform 1 from app_public.account where id = v_account_id for update;
  update app_public.need set is_active = false
  where creator_account_id = v_account_id and is_active;
  perform app_private.decline_open_claims_on_need(n.id, 'need_deactivated')
  from app_public.need n
  where n.creator_account_id = v_account_id and not n.is_active
    and exists (select 1 from app_public.need_claim c where c.need_id = n.id and c.status = 'open');
  update app_public.resource set is_active = false
  where creator_account_id = v_account_id and is_active;

  v_deleted_subject := 'deleted-' || encode(gen_random_bytes(8), 'hex');
  update app_public.account
  set external_subject = case
      when external_subject like 'deleted-%' then external_subject
      else v_deleted_subject
    end,
    display_name = 'Deleted account', bio = null, location = null,
    avatar_url = null, profile_links = '[]'::jsonb, latitude = null,
    longitude = null, activation_verified_at = null, updated_at = now()
  where id = v_account_id;

  update app_private.account_credential
  set login_identifier = 'deleted+' || v_account_id::text || '@mutuity.invalid',
    password_hash = encode(gen_random_bytes(32), 'hex'), is_active = false,
    email_verified_at = null, updated_at = now()
  where account_id = v_account_id;
  delete from app_private.account_identity where account_id = v_account_id;
  delete from app_private.account_auth_token where account_id = v_account_id;
  perform app_private.revoke_account_sessions(v_account_id);
  insert into app_public.operational_log (level, component, message, account_id, metadata)
  values ('info', 'web_api', 'account_deletion_anonymized', v_account_id,
    jsonb_build_object('event', 'account_deletion_anonymized'));
  return true;
end;
$$;
grant execute on function app_public.delete_my_account() to identified_account, admin;
revoke all on function app_public.delete_my_account() from public;
comment on function app_public.delete_my_account() is '@name deleteMyAccount';

create or replace function app_public.latest_landing_items(limit_count integer default 10)
returns table (id uuid, kind text, title text, image_url text, creator_display_name text, created_at timestamptz)
language sql stable security definer
set search_path = app_public, app_private, public
as $$
  with recent_resources as (
    select r.id, 'resource'::text as kind, r.title,
      (select u from unnest(r.image_urls) as u where u is not null and u <> '' limit 1) as image_url,
      coalesce(a.display_name, a.external_subject) as creator_display_name, r.created_at
    from app_public.resource r join app_public.account a on a.id = r.creator_account_id
    where r.is_active and a.external_subject not like 'deleted-%'
      and app_private.is_account_email_verified(a.id)
      and exists (select 1 from unnest(r.image_urls) as u where u is not null and u <> '')
    order by r.created_at desc limit least(greatest(coalesce(limit_count, 10), 1), 50)
  ), recent_needs as (
    select n.id, 'need'::text as kind, n.title,
      (select u from unnest(n.image_urls) as u where u is not null and u <> '' limit 1) as image_url,
      coalesce(a.display_name, a.external_subject) as creator_display_name, n.created_at
    from app_public.need n join app_public.account a on a.id = n.creator_account_id
    where n.is_active and a.external_subject not like 'deleted-%'
      and app_private.is_account_email_verified(a.id) and n.image_urls is not null
      and exists (select 1 from unnest(n.image_urls) as u where u is not null and u <> '')
    order by n.created_at desc limit least(greatest(coalesce(limit_count, 10), 1), 50)
  )
  select * from recent_resources union all select * from recent_needs
  order by created_at desc limit least(greatest(coalesce(limit_count, 10), 1), 50)
$$;
comment on function app_public.latest_landing_items(integer) is '@name latestLandingItems';

create or replace function app_public.list_chat_conversations(
  p_search text default null, p_limit integer default 25, p_offset integer default 0
)
returns table (conversation_kind app_public.chat_context_kind, conversation_id uuid,
  context_id uuid, context_title text, other_account_id uuid, other_account_display_name text,
  other_account_avatar_url text, context_image_url text, last_message_preview text,
  unread_count integer, last_activity_at timestamptz)
language plpgsql stable security definer
set search_path = app_public, app_private, public
as $$
declare v_account_id uuid; v_search text; v_pattern text; v_limit integer; v_offset integer;
begin
  v_account_id := app_private.current_account_id();
  if v_account_id is null then raise exception using message = 'Authentication required'; end if;
  v_search := nullif(btrim(coalesce(p_search, '')), '');
  v_pattern := case when v_search is null then null else '%' || lower(v_search) || '%' end;
  v_limit := greatest(1, least(coalesce(p_limit, 25), 100));
  v_offset := greatest(coalesce(p_offset, 0), 0);
  return query
  with base as (
    select s.* from app_public.chat_conversation_summary s
    where s.participant_account_id = v_account_id
      and app_private.account_not_deleted(s.other_account_id)
      and app_private.chat_listing_visible(s.conversation_kind, s.context_id, v_account_id)
  )
  select b.conversation_kind, b.conversation_id, b.context_id, b.context_title,
    b.other_account_id, coalesce(nullif(a.display_name, ''), a.external_subject), a.avatar_url,
    coalesce(
      (select image_url from unnest(r.image_urls) as image_url where image_url is not null and image_url <> '' limit 1),
      (select image_url from unnest(n.image_urls) as image_url where image_url is not null and image_url <> '' limit 1)),
    b.last_message_preview, b.unread_count, b.last_activity_at
  from base b
  join app_public.account a on a.id = b.other_account_id
  left join app_public.resource r on b.conversation_kind = 'resource' and r.id = b.context_id
  left join app_public.need n on b.conversation_kind = 'need' and n.id = b.context_id
  where v_pattern is null
    or lower(coalesce(b.context_title, '')) like v_pattern
    or lower(coalesce(a.display_name, '')) like v_pattern
    or lower(coalesce(a.external_subject, '')) like v_pattern
    or (b.conversation_kind = 'need' and exists (
      select 1 from app_public.claim_message cm where cm.conversation_id = b.conversation_id
        and lower(cm.body) like v_pattern))
    or (b.conversation_kind = 'resource' and exists (
      select 1 from app_public.resource_message rm where rm.conversation_id = b.conversation_id
        and lower(rm.body) like v_pattern))
  order by b.last_activity_at desc, b.conversation_id limit v_limit offset v_offset;
end;
$$;
comment on function app_public.list_chat_conversations(text,integer,integer) is '@name listChatConversations';

create or replace function app_public.count_chat_conversations(p_search text default null)
returns integer language plpgsql stable security definer
set search_path = app_public, app_private, public
as $$
declare v_account_id uuid; v_search text; v_pattern text; v_count integer;
begin
  v_account_id := app_private.current_account_id();
  if v_account_id is null then raise exception using message = 'Authentication required'; end if;
  v_search := nullif(btrim(coalesce(p_search, '')), '');
  v_pattern := case when v_search is null then null else '%' || lower(v_search) || '%' end;
  with base as (
    select s.* from app_public.chat_conversation_summary s
    where s.participant_account_id = v_account_id
      and app_private.account_not_deleted(s.other_account_id)
      and app_private.chat_listing_visible(s.conversation_kind, s.context_id, v_account_id)
  )
  select count(*)::integer into v_count
  from base b join app_public.account a on a.id = b.other_account_id
  where v_pattern is null
    or lower(coalesce(b.context_title, '')) like v_pattern
    or lower(coalesce(a.display_name, '')) like v_pattern
    or lower(coalesce(a.external_subject, '')) like v_pattern
    or (b.conversation_kind = 'need' and exists (
      select 1 from app_public.claim_message cm where cm.conversation_id = b.conversation_id
        and lower(cm.body) like v_pattern))
    or (b.conversation_kind = 'resource' and exists (
      select 1 from app_public.resource_message rm where rm.conversation_id = b.conversation_id
        and lower(rm.body) like v_pattern));
  return coalesce(v_count, 0);
end;
$$;
comment on function app_public.count_chat_conversations(text) is '@name countChatConversations';

-- Historical deleted accounts can still have activation_verified_at or social
-- identities; do not rely on the email-verification helper for this backfill.
update app_public.need n set is_active = false
from app_public.account a
where a.id = n.creator_account_id and a.external_subject like 'deleted-%' and n.is_active;
select app_private.decline_open_claims_on_need(n.id, 'need_deactivated')
from app_public.need n join app_public.account a on a.id = n.creator_account_id
where a.external_subject like 'deleted-%' and not n.is_active
  and exists (select 1 from app_public.need_claim c where c.need_id = n.id and c.status = 'open');
update app_public.resource r set is_active = false
from app_public.account a
where a.id = r.creator_account_id and a.external_subject like 'deleted-%' and r.is_active;
delete from app_private.account_identity i using app_public.account a
where i.account_id = a.id and a.external_subject like 'deleted-%';
delete from app_private.account_auth_token t using app_public.account a
where t.account_id = a.id and a.external_subject like 'deleted-%';
update app_private.account_session s set revoked_at = now()
from app_public.account a
where s.account_id = a.id and a.external_subject like 'deleted-%' and s.revoked_at is null;
update app_public.account set activation_verified_at = null
where external_subject like 'deleted-%' and activation_verified_at is not null;

revoke delete on app_public.need, app_public.resource from public, anonymous, identified_account, admin;
drop policy if exists resource_delete_policy on app_public.resource;
commit;