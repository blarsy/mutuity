drop function if exists app_public.search_needs(
  numeric,
  numeric,
  text,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  integer
);

-- Remove the previous signature so PostGraphile exposes only one searchNeeds.
drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[], uuid[]
);

drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, integer
);

drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[]
);

drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric
);

drop function if exists app_private.resolve_need_search_coordinates(
  numeric,
  numeric
);

create or replace function app_private.resolve_need_search_coordinates(
  p_latitude numeric,
  p_longitude numeric,
  p_browser_latitude numeric default null,
  p_browser_longitude numeric default null
)
returns table (
  latitude numeric,
  longitude numeric,
  source text
)
language plpgsql
stable
as $$
declare
  v_account_id uuid;
begin
  if p_latitude is not null and p_longitude is not null then
    return query select p_latitude, p_longitude, 'explicit'::text;
    return;
  end if;

  v_account_id := app_private.current_account_id();

  if v_account_id is not null then
    return query
    select a.latitude, a.longitude, 'account'::text
    from app_public.account a
    where a.id = v_account_id
      and a.latitude is not null
      and a.longitude is not null
    limit 1;

    if found then
      return;
    end if;
  end if;

  if p_browser_latitude is not null and p_browser_longitude is not null then
    return query select p_browser_latitude, p_browser_longitude, 'browser'::text;
    return;
  end if;

  return query select 50.6072::numeric, 3.3889::numeric, 'fallback'::text;
end;
$$;

create or replace function app_private.matches_tri_state_filter(
  p_state app_public.tri_state_filter,
  p_value boolean
)
returns boolean
language sql
stable
as $$
  select case
    when p_state = 'set' then p_value is true
    when p_state = 'unset' then p_value is false
    else true
  end
$$;

create or replace function app_private.immutable_unaccent(p_text text)
returns text
language sql
immutable
parallel safe
as $$
  select public.unaccent('public.unaccent', coalesce(p_text, ''))
$$;

create or replace function app_private.account_search_document(
  p_display_name text,
  p_external_subject text
)
returns text
language sql
immutable
parallel safe
as $$
  select lower(
    app_private.immutable_unaccent(
      trim(concat_ws(' ', coalesce(p_display_name, ''), coalesce(p_external_subject, '')))
    )
  )
$$;

create or replace function app_private.need_search_document(
  p_title text,
  p_description text,
  p_required_tooling_text text,
  p_required_competence_text text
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
          coalesce(p_required_tooling_text, ''),
          coalesce(p_required_competence_text, '')
        )
      )
    )
  )
$$;

create or replace function app_private.calculate_need_closeness_score(
  p_need_latitude numeric,
  p_need_longitude numeric,
  p_query_latitude numeric,
  p_query_longitude numeric
)
returns numeric
language sql
immutable
as $$
  select greatest(
    0::numeric,
    100::numeric - least(
      100::numeric,
      (
        6371::numeric * acos(
          least(
            1::double precision,
            greatest(
              -1::double precision,
              cos(radians(p_query_latitude::double precision))
              * cos(radians(p_need_latitude::double precision))
              * cos(radians((p_need_longitude - p_query_longitude)::double precision))
              + sin(radians(p_query_latitude::double precision))
              * sin(radians(p_need_latitude::double precision))
            )
          )
        )
      )::numeric
    )
  )
$$;

create or replace function app_private.calculate_need_ease_of_setup_score(
  p_tooling_required boolean,
  p_competence_required boolean,
  p_multiple_people_required boolean
)
returns numeric
language sql
immutable
as $$
  select greatest(
    0::numeric,
    100::numeric
      - case when p_tooling_required then 25 else 0 end
      - case when p_competence_required then 25 else 0 end
      - case when p_multiple_people_required then 25 else 0 end
  )
$$;

create or replace function app_private.calculate_need_expiration_score(p_expires_at timestamptz)
returns numeric
language sql
stable
as $$
  select case
    when p_expires_at is null then 50::numeric
    when p_expires_at <= now() then 0::numeric
    else greatest(
      0::numeric,
      100::numeric - least(
        100::numeric,
        ((extract(epoch from (p_expires_at - now())) / 3600.0) / 168.0 * 100.0)::numeric
      )
    )
  end
$$;

create or replace function app_public.search_needs(
  latitude numeric default null,
  longitude numeric default null,
  browser_latitude numeric default null,
  browser_longitude numeric default null,
  search_text text default null,
  multiple_people_required app_public.tri_state_filter default 'neutral',
  tooling_required app_public.tri_state_filter default 'neutral',
  competence_required app_public.tri_state_filter default 'neutral',
  object_required app_public.tri_state_filter default 'neutral',
  limit_count integer default 50,
  favor_local_resources boolean default true,
  max_distance_km numeric default null,
  intensities app_public.need_intensity[] default null,
  campaign_ids uuid[] default null,
  exclude_unlocated boolean default false
)
returns setof app_public.search_need_result
language sql
stable
security definer
set search_path = app_public, app_private, public
as $$
  with resolved_location as (
    select latitude as query_latitude, longitude as query_longitude
    from app_private.resolve_need_search_coordinates(
      search_needs.latitude,
      search_needs.longitude,
      search_needs.browser_latitude,
      search_needs.browser_longitude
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
        greatest(coalesce(search_needs.max_distance_km, cd.configured_max_distance_km), 0::numeric)
      ) as effective_max_distance_km
    from configured_distance cd
  ),
  normalized_input as (
    select nullif(lower(app_private.immutable_unaccent(btrim(coalesce(search_needs.search_text, '')))), '')
      as normalized_search_text
  ),
  filtered_needs as (
    select
      n.*,
      coalesce(a.display_name, a.external_subject, 'Unknown account') as creator_display_name,
      r.query_latitude,
      r.query_longitude,
      st.effective_max_distance_km,
      case
        when n.latitude is null or n.longitude is null then st.configured_max_distance_km
        else app_private.calculate_geo_distance_km(
          n.latitude,
          n.longitude,
          r.query_latitude,
          r.query_longitude
        )
      end as distance_km,
      case
        when n.latitude is null or n.longitude is null then
          greatest(0::numeric, 100::numeric - case
            when coalesce(search_needs.favor_local_resources, true) then st.configured_max_distance_km
            else 0::numeric
          end)
        else app_private.calculate_need_closeness_score(
          n.latitude,
          n.longitude,
          r.query_latitude,
          r.query_longitude
        )
      end as closeness_score,
      app_private.calculate_need_ease_of_setup_score(
        n.tooling_required,
        n.competence_required,
        n.multiple_people_required
      ) as ease_of_setup_score,
      app_private.calculate_need_expiration_score(n.expires_at) as expiration_score
    from app_public.need n
    join app_public.account a on a.id = n.creator_account_id
    cross join resolved_location r
    cross join settings st
    cross join normalized_input i
    where n.is_active
      and coalesce(n.expires_at > now(), true)
      and (not coalesce(search_needs.exclude_unlocated, false)
        or (n.latitude is not null and n.longitude is not null))
      and (coalesce(cardinality(search_needs.intensities), 0) = 0
        or n.intensity = any(search_needs.intensities))
      and (coalesce(cardinality(search_needs.campaign_ids), 0) = 0
        or exists (
          select 1
          from app_public.campaign_need cn
          join app_public.campaign c on c.id = cn.campaign_id
          where cn.need_id = n.id
            and cn.campaign_id = any(search_needs.campaign_ids)
            and cn.status = 'accepted'
            and c.moderation_status = 'approved'
            and c.start_at <= now()
            and c.end_at >= now()
        ))
      and app_private.matches_tri_state_filter(search_needs.multiple_people_required, n.multiple_people_required)
      and app_private.matches_tri_state_filter(search_needs.tooling_required, n.tooling_required)
      and app_private.matches_tri_state_filter(search_needs.competence_required, n.competence_required)
      and app_private.matches_tri_state_filter(search_needs.object_required, n.object_required)
      and (
        i.normalized_search_text is null
        or app_private.account_search_document(a.display_name, a.external_subject)
          like '%' || i.normalized_search_text || '%'
        or app_private.need_search_document(
          n.title,
          n.description,
          n.required_tooling_text,
          n.required_competence_text
        ) like '%' || i.normalized_search_text || '%'
      )
  )
  select
    fn.id,
    fn.creator_account_id,
    fn.creator_display_name,
    fn.title,
    fn.description,
    fn.image_urls,
    fn.location,
    fn.latitude,
    fn.longitude,
    fn.intensity,
    fn.proposed_topes_amount,
    fn.object_required,
    fn.competence_required,
    fn.tooling_required,
    fn.multiple_people_required,
    fn.required_competence_text,
    fn.required_tooling_text,
    fn.required_people_count,
    fn.is_active,
    fn.expires_at,
    fn.created_at,
    fn.updated_at,
    round(fn.closeness_score, 2) as closeness_score,
    round(fn.ease_of_setup_score, 2) as ease_of_setup_score,
    round(fn.expiration_score, 2) as expiration_score,
    round((fn.closeness_score * 0.5) + (fn.ease_of_setup_score * 0.3) + (fn.expiration_score * 0.2), 2) as weighted_score,
    fn.query_latitude,
    fn.query_longitude
  from filtered_needs fn
  where fn.distance_km <= fn.effective_max_distance_km
  order by weighted_score desc, fn.created_at desc, fn.id asc
  limit least(greatest(coalesce(search_needs.limit_count, 50), 1), 50)
$$;

comment on function app_public.search_needs(
  numeric,
  numeric,
  numeric,
  numeric,
  text,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  app_public.tri_state_filter,
  integer,
  boolean,
  numeric,
  app_public.need_intensity[],
  uuid[],
  boolean
) is '@name searchNeeds';

revoke all on function app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[], uuid[], boolean
) from public;
grant execute on function app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[], uuid[], boolean
) to anonymous, identified_account, admin;
