begin;

create or replace function app_private.discovery_delivery_valid(p_category text, p_data jsonb)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, app_public
as $$
declare
  v_id text;
begin
  if p_category not in ('new_resource_added', 'new_need_added') then
    return true;
  end if;
  v_id := case when p_category = 'new_resource_added'
    then p_data ->> 'resource_id' else p_data ->> 'need_id' end;
  if v_id is null or v_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if p_category = 'new_resource_added' then
    return exists (
      select 1 from app_public.resource r
      join app_public.account a on a.id = r.creator_account_id
      where r.id = v_id::uuid and r.is_active
        and coalesce(r.expires_at > now(), true)
        and a.external_subject not like 'deleted-%'
        and app_private.is_account_email_verified(a.id)
    );
  end if;
  return exists (
    select 1 from app_public.need n
    join app_public.account a on a.id = n.creator_account_id
    where n.id = v_id::uuid and n.is_active
      and coalesce(n.expires_at > now(), true)
      and a.external_subject not like 'deleted-%'
      and app_private.is_account_email_verified(a.id)
  );
end;
$$;

create or replace function app_private.get_digest_listing_details(
  p_account_id uuid,
  p_item_ids uuid[]
)
returns table (
  digest_item_id uuid,
  event_category text,
  listing_id uuid,
  listing_title text,
  image_url text,
  creator_account_id uuid,
  creator_display_name text
)
language sql
stable
security definer
set search_path = pg_catalog, app_public, app_private
as $$
  with discovery_items as (
    select
      ddi.id,
      ddi.event_category,
      case
        when ddi.event_category = 'new_resource_added'
          and (ddi.payload #>> '{data,resource_id}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (ddi.payload #>> '{data,resource_id}')::uuid
        when ddi.event_category = 'new_need_added'
          and (ddi.payload #>> '{data,need_id}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (ddi.payload #>> '{data,need_id}')::uuid
        else null
      end as listing_id
    from app_private.delivery_digest_item ddi
    where ddi.account_id = p_account_id
      and ddi.id = any(coalesce(p_item_ids, '{}'::uuid[]))
      and ddi.broadcasted_at is null
      and ddi.event_category in ('new_resource_added', 'new_need_added')
  ),
  listings as (
    select
      di.id as digest_item_id,
      di.event_category,
      r.id as listing_id,
      r.title as listing_title,
      (select u from unnest(r.image_urls) with ordinality as images(u, position)
       where u is not null and btrim(u) <> '' order by position limit 1) as image_url,
      r.creator_account_id
    from discovery_items di
    join app_public.resource r on di.event_category = 'new_resource_added' and r.id = di.listing_id
    where r.is_active and coalesce(r.expires_at > now(), true)
    union all
    select
      di.id,
      di.event_category,
      n.id,
      n.title,
      (select u from unnest(n.image_urls) with ordinality as images(u, position)
       where u is not null and btrim(u) <> '' order by position limit 1),
      n.creator_account_id
    from discovery_items di
    join app_public.need n on di.event_category = 'new_need_added' and n.id = di.listing_id
    where n.is_active and coalesce(n.expires_at > now(), true)
  )
  select
    l.digest_item_id,
    l.event_category,
    l.listing_id,
    l.listing_title,
    l.image_url,
    l.creator_account_id,
    nullif(btrim(a.display_name), '')
  from listings l
  join app_public.account a on a.id = l.creator_account_id
  where a.external_subject not like 'deleted-%'
    and app_private.is_account_email_verified(a.id)
    and app_private.discovery_delivery_valid(
      l.event_category,
      case when l.event_category = 'new_resource_added'
        then jsonb_build_object('resource_id', l.listing_id)
        else jsonb_build_object('need_id', l.listing_id)
      end
    );
$$;

revoke all on function app_private.get_digest_listing_details(uuid, uuid[]) from public, anonymous, identified_account, admin;

commit;
