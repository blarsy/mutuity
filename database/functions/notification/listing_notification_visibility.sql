-- A notification belongs to its recipient, including when that recipient is an
-- admin. Hide the entire snapshot for other viewers while its listing or its
-- creator is deleted. Do not infer this from mutable JSON payload fields.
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

-- Restrictive policies compose with the existing recipient-only policies,
-- including for UPDATE ... RETURNING and changes to a notification's FK.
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