-- Canonical listing lifecycle and visibility rules; migration 187 is the
-- immutable deployment snapshot. Inactive legacy needs are always deleted.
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

-- Called only inside the participant-scoped SECURITY DEFINER chat projections.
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

-- Restrictive policies are ANDed with every existing permissive participant,
-- owner and public policy, including any subsequently added permissive policy.
drop policy if exists account_hide_deleted on app_public.account;
create policy account_hide_deleted on app_public.account as restrictive for select
  using (external_subject not like 'deleted-%' or app_private.is_admin());
drop policy if exists need_hide_deleted_creator on app_public.need;
create policy need_hide_deleted_creator on app_public.need as restrictive for select
  using (app_private.account_not_deleted(creator_account_id) or app_private.is_admin());
drop policy if exists resource_hide_deleted_creator on app_public.resource;
create policy resource_hide_deleted_creator on app_public.resource as restrictive for select
  using (app_private.account_not_deleted(creator_account_id) or app_private.is_admin());

-- Serialize creation/reactivation with deletion even when an existing session
-- or a SECURITY DEFINER publishing function races the account deletion.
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

-- Raw RLS cannot constrain SECURITY DEFINER publishers. This also protects an
-- already-authenticated request that races session revocation during deletion.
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

-- This trigger is deliberately SECURITY INVOKER: a worker function runs as its
-- owner; direct SQL/GraphQL runs as the application role. Column-level REVOKE
-- alone cannot override an existing table-level INSERT/UPDATE grant.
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
-- Both functions mutate arbitrary users' claims; only the trusted worker/owner
-- and nested SECURITY DEFINER functions may invoke them.
revoke all on function app_private.expire_overdue_needs_and_claims(),
  app_private.decline_open_claims_on_need(uuid,text) from public, anonymous, identified_account, admin;

-- Physical deletion destroys claim/bid and campaign history. Old clients using
-- generated DELETE mutations must be upgraded or gated before deployment.
revoke delete on app_public.need, app_public.resource from public, anonymous, identified_account, admin;
drop policy if exists resource_delete_policy on app_public.resource;