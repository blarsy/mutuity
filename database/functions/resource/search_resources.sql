-- Remove the previous signature so PostGraphile exposes only one searchResources.
drop function if exists app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[],
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, uuid[]
);

drop function if exists app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[],
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric
);

drop function if exists app_public.search_resources(
  numeric,
  numeric,
  numeric,
  numeric,
  text,
  text[],
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  integer
);

drop function if exists app_public.search_resources(
  numeric,
  numeric,
  numeric,
  numeric,
  text,
  integer[],
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  integer
);

create or replace function app_private.calculate_geo_distance_km(
  p_item_latitude numeric,
  p_item_longitude numeric,
  p_query_latitude numeric,
  p_query_longitude numeric
)
returns numeric
language sql
immutable
as $$
  select (
    6371::numeric * acos(
      least(
        1::double precision,
        greatest(
          -1::double precision,
          cos(radians(p_query_latitude::double precision))
          * cos(radians(p_item_latitude::double precision))
          * cos(radians((p_item_longitude - p_query_longitude)::double precision))
          + sin(radians(p_query_latitude::double precision))
          * sin(radians(p_item_latitude::double precision))
        )
      )
    )
  )::numeric
$$;

create or replace function app_private.resource_search_document(
  p_title text,
  p_description text,
  p_category_labels text[]
)
returns text
language sql
immutable
parallel safe
as $$
  select lower(
    app_private.immutable_unaccent(
      trim(
        concat_ws(
          ' ',
          coalesce(p_title, ''),
          coalesce(p_description, ''),
          array_to_string(coalesce(p_category_labels, '{}'::text[]), ' ')
        )
      )
    )
  )
$$;

create or replace function app_private.get_local_exchange_max_distance_km()
returns numeric
language plpgsql
stable
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_value text;
  v_distance numeric := 50;
begin
  select s.value_text
  into v_value
  from app_public.system_setting s
  where s.key = 'local_exchange_max_distance_km';

  begin
    if v_value is not null then
      v_distance := greatest(0::numeric, least(v_value::numeric, 500::numeric));
    end if;
  exception
    when invalid_text_representation then
      v_distance := 50;
  end;

  return v_distance;
end;
$$;

create or replace function app_public.search_resources(
  latitude numeric default null,
  longitude numeric default null,
  browser_latitude numeric default null,
  browser_longitude numeric default null,
  search_text text default null,
  category_codes integer[] default null,
  is_product app_public.tri_state_filter default 'neutral',
  is_service app_public.tri_state_filter default 'neutral',
  can_be_given app_public.tri_state_filter default 'neutral',
  can_be_exchanged app_public.tri_state_filter default 'neutral',
  can_be_taken_away app_public.tri_state_filter default 'neutral',
  can_be_delivered app_public.tri_state_filter default 'neutral',
  limit_count integer default 50,
  favor_local_resources boolean default true,
  max_distance_km numeric default null,
  campaign_ids uuid[] default null,
  exclude_unlocated boolean default false
)
returns table (
  id uuid,
  creator_account_id uuid,
  creator_display_name text,
  title text,
  description text,
  location text,
  latitude numeric,
  longitude numeric,
  intensity app_public.need_intensity,
  default_token_amount integer,
  category_labels text[],
  is_product boolean,
  is_service boolean,
  can_be_given boolean,
  can_be_exchanged boolean,
  can_be_taken_away boolean,
  can_be_delivered boolean,
  is_active boolean,
  expires_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  image_urls text[],
  distance_km numeric,
  query_latitude numeric,
  query_longitude numeric
)
language sql
stable
security definer
set search_path = app_public, app_private, public
as $$
  with resolved_location as (
    select latitude as query_latitude, longitude as query_longitude
    from app_private.resolve_need_search_coordinates(
      search_resources.latitude,
      search_resources.longitude,
      search_resources.browser_latitude,
      search_resources.browser_longitude
    )
  ),
  configured_distance as (
    select app_private.get_local_exchange_max_distance_km() as configured_max_distance_km
  ),
  settings as (
    select
      cd.configured_max_distance_km,
      least(
        cd.configured_max_distance_km,
        greatest(coalesce(search_resources.max_distance_km, cd.configured_max_distance_km), 0::numeric)
      ) as effective_max_distance_km
    from configured_distance cd
  ),
  normalized_input as (
    select
      nullif(lower(app_private.immutable_unaccent(btrim(coalesce(search_resources.search_text, '')))), '')
        as normalized_search_text,
      array(
        select distinct requested_code
        from unnest(coalesce(search_resources.category_codes, array[]::integer[])) as requested_code
        where requested_code is not null
        order by requested_code
      ) as requested_category_codes
  ),
  filtered_resources as (
    select
      r.*,
      coalesce(a.display_name, a.external_subject, 'Unknown account') as creator_display_name,
      rl.query_latitude,
      rl.query_longitude,
      st.effective_max_distance_km,
      st.configured_max_distance_km,
      coalesce(category_lookup.category_labels, '{}'::text[]) as category_labels,
      case
        when r.latitude is null or r.longitude is null then
          case
            when coalesce(search_resources.favor_local_resources, true) then st.configured_max_distance_km
            else 0::numeric
          end
        else app_private.calculate_geo_distance_km(
          r.latitude,
          r.longitude,
          rl.query_latitude,
          rl.query_longitude
        )
      end as distance_km
    from app_public.resource r
    join app_public.account a on a.id = r.creator_account_id
    cross join resolved_location rl
    cross join settings st
    cross join normalized_input ni
    left join lateral (
      select coalesce(array_agg(rc.label order by rc.sort_order, rc.code), '{}'::text[]) as category_labels
      from app_public.resource_category_assignment rca
      join app_public.resource_category rc
        on rc.code = rca.category_code
       and rc.is_active
      where rca.resource_id = r.id
    ) category_lookup on true
    where r.is_active
      and coalesce(r.expires_at > now(), true)
      and (not coalesce(search_resources.exclude_unlocated, false)
        or (r.latitude is not null and r.longitude is not null))
      and (coalesce(cardinality(search_resources.campaign_ids), 0) = 0
        or exists (
          select 1
          from app_public.campaign_resource cr
          join app_public.campaign c on c.id = cr.campaign_id
          where cr.resource_id = r.id
            and cr.campaign_id = any(search_resources.campaign_ids)
            and cr.status = 'accepted'
            and c.moderation_status = 'approved'
            and c.start_at <= now()
            and c.end_at >= now()
        ))
      and app_private.matches_tri_state_filter(search_resources.is_product, r.is_product)
      and app_private.matches_tri_state_filter(search_resources.is_service, r.is_service)
      and app_private.matches_tri_state_filter(search_resources.can_be_given, r.can_be_given)
      and app_private.matches_tri_state_filter(search_resources.can_be_exchanged, r.can_be_exchanged)
      and app_private.matches_tri_state_filter(search_resources.can_be_taken_away, r.can_be_taken_away)
      and app_private.matches_tri_state_filter(search_resources.can_be_delivered, r.can_be_delivered)
      and (
        ni.normalized_search_text is null
        or app_private.account_search_document(a.display_name, a.external_subject)
          like '%' || ni.normalized_search_text || '%'
        or app_private.resource_search_document(
          r.title,
          r.description,
          coalesce(category_lookup.category_labels, '{}'::text[])
        ) like '%' || ni.normalized_search_text || '%'
      )
      and (
        coalesce(array_length(ni.requested_category_codes, 1), 0) = 0
        or exists (
          select 1
          from app_public.resource_category_assignment rca
          where rca.resource_id = r.id
            and rca.category_code = any (ni.requested_category_codes)
        )
      )
  )
  select
    fr.id,
    fr.creator_account_id,
    fr.creator_display_name,
    fr.title,
    fr.description,
    fr.location,
    fr.latitude,
    fr.longitude,
    fr.intensity,
    fr.default_token_amount,
    fr.category_labels,
    fr.is_product,
    fr.is_service,
    fr.can_be_given,
    fr.can_be_exchanged,
    fr.can_be_taken_away,
    fr.can_be_delivered,
    fr.is_active,
    fr.expires_at,
    fr.created_at,
    fr.updated_at,
    fr.image_urls,
    round(fr.distance_km, 3) as distance_km,
    fr.query_latitude,
    fr.query_longitude
  from filtered_resources fr
  where case
    when fr.latitude is null or fr.longitude is null then fr.configured_max_distance_km
    else fr.distance_km
  end <= fr.effective_max_distance_km
  order by fr.distance_km asc, fr.created_at desc, fr.id asc
  limit least(greatest(coalesce(search_resources.limit_count, 50), 1), 50)
$$;

comment on function app_public.search_resources(
  numeric,
  numeric,
  numeric,
  numeric,
  text,
  integer[],
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  integer,
  boolean,
  numeric,
  uuid[],
  boolean
) is '@name searchResources';

-- Preserve the existing resource search ACL, including PUBLIC execute.
grant execute on function app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[],
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, uuid[], boolean
) to public, anonymous, identified_account, admin;
