begin;

create or replace function app_private.enqueue_new_need_delivery(
  p_need_id uuid,
  p_min_score numeric default 35,
  p_limit_count integer default 100
)
returns integer
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_need record;
  v_target record;
  v_delivery_id uuid;
  v_count integer := 0;
begin
  select
    n.id,
    n.title,
    n.location,
    n.creator_account_id
  into v_need
  from app_public.need n
  where n.id = p_need_id
    and n.is_active
    and coalesce(n.expires_at > now(), true);

  if v_need.id is null then
    return 0;
  end if;

  for v_target in
    select n.account_id, n.weighted_score
    from app_private.get_accounts_to_notify_of_new_need(
      p_need_id,
      p_min_score,
      p_limit_count
    ) n
  loop
    v_delivery_id := app_private.dispatch_preference_managed_event(
      v_target.account_id,
      'new_need_added',
      'New need added near you',
      coalesce(v_need.title, 'A new need has been added'),
      jsonb_build_object(
        'need_id', v_need.id,
        'need_title', v_need.title,
        'need_location', v_need.location,
        'weighted_score', v_target.weighted_score
      )
    );

    if v_delivery_id is not null then
      v_count := v_count + 1;
    end if;
  end loop;

  return v_count;
end;
$$;

create or replace function app_private.trigger_enqueue_new_need_delivery()
returns trigger
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
begin
  if new.is_active and coalesce(new.expires_at > now(), true) then
    perform app_private.enqueue_new_need_delivery(new.id);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_need_enqueue_new_need_delivery on app_public.need;

create trigger trg_need_enqueue_new_need_delivery
after insert on app_public.need
for each row
execute function app_private.trigger_enqueue_new_need_delivery();

comment on function app_private.enqueue_new_need_delivery(uuid, numeric, integer) is
  'Selects target accounts for a newly inserted need and routes each eligible out-of-app event according to saved preferences.';

revoke all on function app_private.enqueue_new_need_delivery(uuid, numeric, integer) from public;
revoke all on function app_private.trigger_enqueue_new_need_delivery() from public;

commit;
