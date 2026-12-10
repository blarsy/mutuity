begin;

-- Older migrations may load today's canonical functions on a fresh database.
-- Prefer that signature on reruns; otherwise use the immediately previous one.
create temporary table migration_185_search_acl (
  function_name text primary key,
  owner_oid oid not null,
  acl aclitem[] not null
) on commit drop;

insert into migration_185_search_acl
select names.function_name, p.proowner, coalesce(p.proacl, acldefault('f', p.proowner))
from (values
  ('search_needs',
  'app_public.search_needs(numeric,numeric,numeric,numeric,text,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,app_public.need_intensity[],uuid[],boolean)',
   'app_public.search_needs(numeric,numeric,numeric,numeric,text,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,app_public.need_intensity[],uuid[])',
   'app_public.search_needs(numeric,numeric,numeric,numeric,text,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,app_public.need_intensity[])'),
  ('search_resources',
    'app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,uuid[],boolean)',
   'app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,uuid[])',
   'app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric)')
) as names(function_name, future_signature, current_signature, previous_signature)
join pg_catalog.pg_proc p on p.oid = coalesce(
  to_regprocedure(names.current_signature), to_regprocedure(names.future_signature), to_regprocedure(names.previous_signature)
)::oid;

-- Retire historical signatures without CASCADE so unexpected dependencies fail safely.
-- Migrations 082/106 load the current canonical files on a fresh install.
-- Retire their newer signature here; migration 186 reinstates it with this ACL.
drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[], uuid[], boolean
);
drop function if exists app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[], app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, integer, boolean, numeric, uuid[], boolean
);
drop function if exists app_public.search_needs(
  numeric, numeric, text, app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, integer
);
drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter, integer
);
drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric
);
drop function if exists app_public.search_needs(
  numeric, numeric, numeric, numeric, text, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[]
);
drop function if exists app_public.search_resources(
  numeric, numeric, numeric, numeric, text, text[], app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, integer
);
drop function if exists app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[], app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, integer
);
drop function if exists app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[], app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter, integer, boolean, numeric
);

-- Fail safely if an unexpected overload exists; do not remove unknown functions.
do $$
declare
  obsolete regprocedure;
begin
  for obsolete in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app_public'
      and p.proname in ('search_needs', 'search_resources')
      and p.oid <> coalesce(to_regprocedure(
        case p.proname
          when 'search_needs' then 'app_public.search_needs(numeric,numeric,numeric,numeric,text,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,app_public.need_intensity[],uuid[])'
          else 'app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,uuid[])'
        end
      )::oid, 0::oid)
  loop
    raise exception 'Unexpected search function overload: %', obsolete;
  end loop;
end;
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
  campaign_ids uuid[] default null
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
  uuid[]
) is '@name searchNeeds';

revoke all on function app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[], uuid[]
) from public;
grant execute on function app_public.search_needs(
  numeric, numeric, numeric, numeric, text,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, app_public.need_intensity[], uuid[]
) to anonymous, identified_account, admin;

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
  campaign_ids uuid[] default null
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
  uuid[]
) is '@name searchResources';

-- Preserve the existing resource search ACL, including PUBLIC execute.
grant execute on function app_public.search_resources(
  numeric, numeric, numeric, numeric, text, integer[],
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  app_public.tri_state_filter, app_public.tri_state_filter,
  integer, boolean, numeric, uuid[]
) to public, anonymous, identified_account, admin;

-- The canonical grants above remain the defaults only when no prior function
-- exists. Otherwise replace *all* direct grants, including defaults and grants
-- added above, with the captured ACL. GRANTED BY retains delegated grantors;
-- a migration role unable to restore them must fail rather than widen access.
do $$
declare
  saved record;
  entry record;
  target regprocedure;
  grantee_sql text;
  remaining integer;
  previous_remaining integer;
  migration_role name := current_user;
  temporary_schema_usage boolean;
begin
  for saved in select * from migration_185_search_acl loop
    target := case saved.function_name
      when 'search_needs' then 'app_public.search_needs(numeric,numeric,numeric,numeric,text,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,app_public.need_intensity[],uuid[])'::regprocedure
      else 'app_public.search_resources(numeric,numeric,numeric,numeric,text,integer[],app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,app_public.tri_state_filter,integer,boolean,numeric,uuid[])'::regprocedure
    end;

    if (select proowner from pg_catalog.pg_proc where oid = target) <> saved.owner_oid then
      execute format('alter function %s owner to %I', target, pg_get_userbyid(saved.owner_oid));
    end if;

    for entry in
      select a.* from pg_catalog.pg_proc p,
        lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.oid = target
    loop
      if not exists (
        select 1 from pg_catalog.pg_proc p,
          lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        where p.oid = target and a.grantor = entry.grantor and a.grantee = entry.grantee
          and a.privilege_type = entry.privilege_type
      ) then
        continue;
      end if;
      grantee_sql := case when entry.grantee = 0 then 'PUBLIC' else format('%I', pg_get_userbyid(entry.grantee)) end;
      temporary_schema_usage := not has_schema_privilege(entry.grantor, 'app_public', 'USAGE');
      if temporary_schema_usage then
        execute format('grant usage on schema app_public to %I', pg_get_userbyid(entry.grantor));
      end if;
      execute format('set local role %I', pg_get_userbyid(entry.grantor));
      execute format('revoke all on function %s from %s granted by %I cascade',
        target, grantee_sql, pg_get_userbyid(entry.grantor));
      execute format('set local role %I', migration_role);
      if temporary_schema_usage then
        execute format('revoke usage on schema app_public from %I', pg_get_userbyid(entry.grantor));
      end if;
    end loop;

    -- Replay grant-option chains in dependency order, preserving each grantor.
    create temporary table migration_185_pending_grants on commit drop as
      select * from aclexplode(saved.acl);
    loop
      select count(*) into remaining from migration_185_pending_grants;
      exit when remaining = 0;
      previous_remaining := remaining;
      for entry in select * from migration_185_pending_grants loop
        if has_function_privilege(entry.grantor, target, 'EXECUTE WITH GRANT OPTION') then
          grantee_sql := case when entry.grantee = 0 then 'PUBLIC' else format('%I', pg_get_userbyid(entry.grantee)) end;
          temporary_schema_usage := not has_schema_privilege(entry.grantor, 'app_public', 'USAGE');
          if temporary_schema_usage then
            execute format('grant usage on schema app_public to %I', pg_get_userbyid(entry.grantor));
          end if;
          execute format('set local role %I', pg_get_userbyid(entry.grantor));
          execute format('grant execute on function %s to %s%s granted by %I',
            target, grantee_sql, case when entry.is_grantable then ' with grant option' else '' end,
            pg_get_userbyid(entry.grantor));
          execute format('set local role %I', migration_role);
          if temporary_schema_usage then
            execute format('revoke usage on schema app_public from %I', pg_get_userbyid(entry.grantor));
          end if;
          delete from migration_185_pending_grants
            where grantor = entry.grantor and grantee = entry.grantee
              and privilege_type = entry.privilege_type and is_grantable = entry.is_grantable;
        end if;
      end loop;
      select count(*) into remaining from migration_185_pending_grants;
      if remaining = previous_remaining then
        raise exception 'Cannot restore search function grant chain for %', target;
      end if;
    end loop;
    drop table migration_185_pending_grants;

    if exists (
      (select * from aclexplode(saved.acl)
       except select a.* from pg_catalog.pg_proc p,
         lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = target)
      union all
      (select a.* from pg_catalog.pg_proc p,
         lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = target
       except select * from aclexplode(saved.acl))
    ) then
      raise exception 'Search function ACL restoration mismatch for %', target;
    end if;
  end loop;
end;
$$;

drop table migration_185_search_acl;

commit;