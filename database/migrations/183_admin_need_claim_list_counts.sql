begin;

-- Preserve deployed migration 182 and replace its bounded functions with full
-- filtered-count outputs so the admin lists paginate across all matching rows.
drop function app_public.admin_list_needs(text, integer, integer);
drop function app_public.admin_list_claims(text, integer, integer);

create or replace function app_public.admin_list_needs(
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  title text,
  creator_name text,
  intensity app_public.need_intensity,
  token_amount integer,
  location text,
  is_active boolean,
  created_at timestamptz,
  expiration_datetime timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, app_public, app_private
as $$
declare
  v_account_id uuid := app_private.current_account_id();
  v_search text := nullif(btrim(p_search), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 500));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if not app_private.is_admin() or v_account_id is null or not exists (
    select 1 from app_public.account a where a.id = v_account_id and a.role_name = 'admin'
  ) then
    raise exception using message = 'Only administrators can access admin support data';
  end if;

  return query
  with filtered as (
    select
      n.id,
      n.title,
      a.display_name as creator_name,
      n.intensity,
      coalesce(n.proposed_topes_amount, 0)::integer as token_amount,
      n.location,
      n.is_active,
      n.created_at,
      n.expires_at as expiration_datetime
    from app_public.need n
    join app_public.account a on a.id = n.creator_account_id
    where v_search is null
       or coalesce(n.title, '') ilike ('%' || v_search || '%')
       or coalesce(a.display_name, '') ilike ('%' || v_search || '%')
  )
  select
    f.id,
    f.title,
    f.creator_name,
    f.intensity,
    f.token_amount,
    f.location,
    f.is_active,
    f.created_at,
    f.expiration_datetime,
    count(*) over ()
  from filtered f
  order by f.created_at desc, f.id desc
  limit v_limit
  offset v_offset;
end;
$$;

create or replace function app_public.admin_list_claims(
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  claimer_name text,
  need_creator_name text,
  need_title text,
  status app_public.need_claim_status,
  created_at timestamptz,
  updated_at timestamptz,
  settled_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, app_public, app_private
as $$
declare
  v_account_id uuid := app_private.current_account_id();
  v_search text := nullif(btrim(p_search), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 500));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  if not app_private.is_admin() or v_account_id is null or not exists (
    select 1 from app_public.account a where a.id = v_account_id and a.role_name = 'admin'
  ) then
    raise exception using message = 'Only administrators can access admin support data';
  end if;

  return query
  with filtered as (
    select
      nc.id,
      claimer.display_name as claimer_name,
      creator.display_name as need_creator_name,
      n.title as need_title,
      nc.status,
      nc.created_at,
      nc.updated_at,
      nc.settled_at
    from app_public.need_claim nc
    join app_public.need n on n.id = nc.need_id
    join app_public.account claimer on claimer.id = nc.claimer_account_id
    join app_public.account creator on creator.id = n.creator_account_id
    where v_search is null
       or coalesce(claimer.display_name, '') ilike ('%' || v_search || '%')
       or coalesce(creator.display_name, '') ilike ('%' || v_search || '%')
       or coalesce(n.title, '') ilike ('%' || v_search || '%')
  )
  select
    f.id,
    f.claimer_name,
    f.need_creator_name,
    f.need_title,
    f.status,
    f.created_at,
    f.updated_at,
    f.settled_at,
    count(*) over ()
  from filtered f
  order by f.created_at desc, f.id desc
  limit v_limit
  offset v_offset;
end;
$$;

grant execute on function app_public.admin_list_needs(text, integer, integer) to admin;
grant execute on function app_public.admin_list_claims(text, integer, integer) to admin;
revoke all on function app_public.admin_list_needs(text, integer, integer) from public;
revoke all on function app_public.admin_list_claims(text, integer, integer) from public;
comment on function app_public.admin_list_needs(text, integer, integer) is '@name adminListNeeds';
comment on function app_public.admin_list_claims(text, integer, integer) is '@name adminListClaims';

commit;
