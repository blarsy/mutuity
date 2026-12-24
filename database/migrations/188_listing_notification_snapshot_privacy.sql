begin;

-- Canonical source: database/functions/notification/listing_notification_visibility.sql
-- Keep recipient isolation, including for admins; hide complete snapshots from
-- nonowners after deletion without trusting any JSON payload field.
create or replace function app_private.need_claim_notification_visible(p_claim_id uuid, p_recipient uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, app_public, app_private
as $$
  select p_recipient = app_private.current_account_id() and exists (
    select 1 from app_public.need_claim c
    join app_public.need n on n.id = c.need_id
    join app_public.account a on a.id = n.creator_account_id
    where c.id = p_claim_id and (
      app_private.is_admin() or n.creator_account_id = p_recipient
      or (n.is_active and a.external_subject not like 'deleted-%')
    )
  );
$$;

create or replace function app_private.resource_bid_notification_visible(p_bid_id uuid, p_recipient uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, app_public, app_private
as $$
  select p_recipient = app_private.current_account_id() and exists (
    select 1 from app_public.resource_bid b
    join app_public.resource r on r.id = b.resource_id
    join app_public.account a on a.id = r.creator_account_id
    where b.id = p_bid_id and (
      app_private.is_admin() or r.creator_account_id = p_recipient
      or (r.is_active and a.external_subject not like 'deleted-%')
    )
  );
$$;

-- Account notifications have no typed listing FK. Only these known producer
-- formats are listing-related; malformed or missing references fail closed.
create or replace function app_private.account_notification_visible(p_event_type text, p_payload jsonb, p_recipient uuid)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, app_public, app_private
as $$
declare
  v_kind text;
  v_id_text text;
  v_id uuid;
begin
  if p_recipient is distinct from app_private.current_account_id() then return false; end if;
  if p_event_type not in ('campaign_listing_pending', 'campaign_listing_accepted', 'campaign_listing_rejected',
                          'need_claim_received', 'resource_bid_received', 'chat_message_received') then
    return true;
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then return false; end if;
  if p_event_type in ('campaign_listing_pending', 'campaign_listing_accepted', 'campaign_listing_rejected') then
    if jsonb_typeof(p_payload->'listingKind') is distinct from 'string'
       or jsonb_typeof(p_payload->'listingId') is distinct from 'string' then return false; end if;
    v_kind := p_payload->>'listingKind'; v_id_text := p_payload->>'listingId';
  elsif p_event_type = 'chat_message_received' then
    if jsonb_typeof(p_payload->'conversationKind') is distinct from 'string'
       or jsonb_typeof(p_payload->'contextId') is distinct from 'string' then return false; end if;
    v_kind := p_payload->>'conversationKind'; v_id_text := p_payload->>'contextId';
  elsif p_event_type = 'need_claim_received' then
    if jsonb_typeof(p_payload->'needId') is distinct from 'string' then return false; end if;
    v_kind := 'need'; v_id_text := p_payload->>'needId';
  else
    if jsonb_typeof(p_payload->'resourceId') is distinct from 'string' then return false; end if;
    v_kind := 'resource'; v_id_text := p_payload->>'resourceId';
  end if;
  if v_kind not in ('need', 'resource') or v_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_id := v_id_text::uuid;
  if v_kind = 'need' then
    return exists (select 1 from app_public.need n join app_public.account a on a.id=n.creator_account_id
      where n.id=v_id and (app_private.is_admin() or n.creator_account_id=p_recipient
        or (n.is_active and a.external_subject not like 'deleted-%')));
  end if;
  return exists (select 1 from app_public.resource r join app_public.account a on a.id=r.creator_account_id
    where r.id=v_id and (app_private.is_admin() or r.creator_account_id=p_recipient
      or (r.is_active and a.external_subject not like 'deleted-%')));
end;
$$;

revoke all on function app_private.need_claim_notification_visible(uuid, uuid) from public;
revoke all on function app_private.resource_bid_notification_visible(uuid, uuid) from public;
revoke all on function app_private.account_notification_visible(text, jsonb, uuid) from public;
grant execute on function app_private.need_claim_notification_visible(uuid, uuid) to identified_account, admin;
grant execute on function app_private.resource_bid_notification_visible(uuid, uuid) to identified_account, admin;
grant execute on function app_private.account_notification_visible(text, jsonb, uuid) to identified_account, admin;

drop policy if exists need_claim_notification_listing_visible on app_public.need_claim_notification;
create policy need_claim_notification_listing_visible on app_public.need_claim_notification
  as restrictive for select using (app_private.need_claim_notification_visible(need_claim_id, recipient_account_id));
drop policy if exists need_claim_notification_listing_update on app_public.need_claim_notification;
create policy need_claim_notification_listing_update on app_public.need_claim_notification
  as restrictive for update
  using (app_private.need_claim_notification_visible(need_claim_id, recipient_account_id))
  with check (app_private.need_claim_notification_visible(need_claim_id, recipient_account_id));

drop policy if exists resource_bid_notification_listing_visible on app_public.resource_bid_notification;
create policy resource_bid_notification_listing_visible on app_public.resource_bid_notification
  as restrictive for select using (app_private.resource_bid_notification_visible(resource_bid_id, recipient_account_id));
drop policy if exists resource_bid_notification_listing_update on app_public.resource_bid_notification;
create policy resource_bid_notification_listing_update on app_public.resource_bid_notification
  as restrictive for update
  using (app_private.resource_bid_notification_visible(resource_bid_id, recipient_account_id))
  with check (app_private.resource_bid_notification_visible(resource_bid_id, recipient_account_id));

drop policy if exists account_notification_listing_visible on app_public.account_notification;
create policy account_notification_listing_visible on app_public.account_notification
  as restrictive for select using (app_private.account_notification_visible(event_type, payload, recipient_account_id));
drop policy if exists account_notification_listing_update on app_public.account_notification;
create policy account_notification_listing_update on app_public.account_notification
  as restrictive for update
  using (app_private.account_notification_visible(event_type, payload, recipient_account_id))
  with check (app_private.account_notification_visible(event_type, payload, recipient_account_id));

-- SECURITY DEFINER functions do not inherit table RLS, so apply the identical
-- visibility check to both row-returning mutations and the global operations.
create or replace function app_public.mark_account_notification_read(
  notification_id uuid
)
returns app_public.account_notification
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_notification app_public.account_notification;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  update app_public.account_notification
  set read_at = coalesce(read_at, now())
  where id = mark_account_notification_read.notification_id
    and recipient_account_id = v_account_id
    and app_private.account_notification_visible(event_type, payload, recipient_account_id)
  returning * into v_notification;

  if not found then
    raise exception using message = 'Account notification not found';
  end if;

  return v_notification;
end;
$$;

create or replace function app_public.mark_need_claim_notification_read(
  notification_id uuid
)
returns app_public.need_claim_notification
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_notification app_public.need_claim_notification;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  update app_public.need_claim_notification
  set read_at = coalesce(read_at, now())
  where id = mark_need_claim_notification_read.notification_id
    and recipient_account_id = v_account_id
    and app_private.need_claim_notification_visible(need_claim_id, recipient_account_id)
  returning * into v_notification;

  if not found then
    raise exception using message = 'Need claim notification not found';
  end if;

  return v_notification;
end;
$$;

create or replace function app_public.mark_resource_bid_notification_read(
  notification_id uuid
)
returns app_public.resource_bid_notification
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_notification app_public.resource_bid_notification;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  update app_public.resource_bid_notification
  set read_at = coalesce(read_at, now())
  where id = mark_resource_bid_notification_read.notification_id
    and recipient_account_id = v_account_id
    and app_private.resource_bid_notification_visible(resource_bid_id, recipient_account_id)
  returning * into v_notification;

  if not found then
    raise exception using message = 'Resource bid notification not found';
  end if;

  return v_notification;
end;
$$;

create or replace function app_public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_need_count integer := 0;
  v_resource_count integer := 0;
  v_account_count integer := 0;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  update app_public.need_claim_notification
  set read_at = now()
  where recipient_account_id = v_account_id
    and app_private.need_claim_notification_visible(need_claim_id, recipient_account_id)
    and read_at is null;
  get diagnostics v_need_count = row_count;

  update app_public.resource_bid_notification
  set read_at = now()
  where recipient_account_id = v_account_id
    and app_private.resource_bid_notification_visible(resource_bid_id, recipient_account_id)
    and read_at is null;
  get diagnostics v_resource_count = row_count;

  update app_public.account_notification
  set read_at = now()
  where recipient_account_id = v_account_id
    and app_private.account_notification_visible(event_type, payload, recipient_account_id)
    and read_at is null;
  get diagnostics v_account_count = row_count;

  return v_need_count + v_resource_count + v_account_count;
end;
$$;

create or replace function app_public.count_unread_notifications()
returns integer
language plpgsql
stable
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_count integer;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  select coalesce(sum(unread_count), 0)::integer
  into v_count
  from (
    select count(*)::integer as unread_count
    from app_public.need_claim_notification
    where recipient_account_id = v_account_id and read_at is null
      and app_private.need_claim_notification_visible(need_claim_id, recipient_account_id)
    union all
    select count(*)::integer as unread_count
    from app_public.resource_bid_notification
    where recipient_account_id = v_account_id and read_at is null
      and app_private.resource_bid_notification_visible(resource_bid_id, recipient_account_id)
    union all
    select count(*)::integer as unread_count
    from app_public.account_notification
    where recipient_account_id = v_account_id and read_at is null
      and app_private.account_notification_visible(event_type, payload, recipient_account_id)
  ) unread_notifications;

  return coalesce(v_count, 0);
end;
$$;

commit;