-- Invoker rights preserve need/resource RLS, including owner and admin rules.
-- Filtering inside the set-returning function happens before GraphQL pagination.
create or replace function app_public.active_profile_needs(p_account_id uuid)
returns setof app_public.need language sql stable security invoker
set search_path = pg_catalog, app_public
as $$
  select n.* from app_public.need n
  where n.creator_account_id = p_account_id and n.is_active
    and (n.expires_at is null or n.expires_at > now())
  order by n.id desc;
$$;

create or replace function app_public.active_profile_resources(p_account_id uuid)
returns setof app_public.resource language sql stable security invoker
set search_path = pg_catalog, app_public
as $$
  select r.* from app_public.resource r
  where r.creator_account_id = p_account_id and r.is_active
    and (r.expires_at is null or r.expires_at > now())
  order by r.id desc;
$$;

revoke all on function app_public.active_profile_needs(uuid), app_public.active_profile_resources(uuid) from public;
grant execute on function app_public.active_profile_needs(uuid), app_public.active_profile_resources(uuid)
  to anonymous, identified_account, admin;
comment on function app_public.active_profile_needs(uuid) is '@name activeProfileNeeds';
comment on function app_public.active_profile_resources(uuid) is '@name activeProfileResources';