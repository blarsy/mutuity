begin;

-- Canonical source: database/functions/claim/cancel_need_claim.sql.
-- CREATE OR REPLACE preserves the existing function owner and privileges.
create or replace function app_public.cancel_need_claim(need_claim_id uuid)
returns app_public.need_claim
language plpgsql
security definer
set search_path = app_public, app_private, public
as $$
declare
  v_account_id uuid;
  v_claim      app_public.need_claim;
  v_need_id uuid;
  v_creator_id uuid;
  v_locked_creator_id uuid;
begin
  v_account_id := app_private.current_account_id();

  if v_account_id is null then
    raise exception using message = 'Authentication required';
  end if;

  -- Authorize before waiting on any other account's locks. In particular, an
  -- unrelated caller must not be able to probe whether a creator is busy.
  select nc.* into v_claim
  from app_public.need_claim nc
  where nc.id = cancel_need_claim.need_claim_id;

  if not found then
    raise exception using message = 'Need claim not found';
  end if;

  if v_claim.claimer_account_id <> v_account_id then
    raise exception using message = 'Only the claimer can cancel this claim';
  end if;

  v_need_id := v_claim.need_id;
  select n.creator_account_id into v_creator_id
  from app_public.need n where n.id = v_need_id;
  if not found then
    raise exception using message = 'Need claim not found';
  end if;

  -- Match account deletion and claim_need: creator, then listing, then claim.
  -- KEY SHARE conflicts with delete_my_account's explicit FOR UPDATE, while
  -- remaining compatible with notification foreign-key checks.
  perform 1 from app_public.account where id = v_creator_id for key share;
  select n.creator_account_id into v_locked_creator_id
  from app_public.need n where n.id = v_need_id for update;
  if not found then
    raise exception using message = 'Need claim not found';
  end if;
  if v_locked_creator_id is distinct from v_creator_id then
    raise exception using message = 'Need claim is no longer open';
  end if;

  select nc.* into v_claim
  from app_public.need_claim nc
  where nc.id = cancel_need_claim.need_claim_id
  for update;
  if not found then
    raise exception using message = 'Need claim not found';
  end if;
  if v_claim.claimer_account_id <> v_account_id then
    raise exception using message = 'Only the claimer can cancel this claim';
  end if;
  if v_claim.need_id is distinct from v_need_id then
    raise exception using message = 'Need claim is no longer open';
  end if;

  -- Idempotent: already withdrawn, just return
  if v_claim.status = 'withdrawn' then
    return v_claim;
  end if;

  if v_claim.status <> 'open' then
    raise exception using message = 'Need claim is no longer open';
  end if;

  update app_public.need_claim
  set status     = 'withdrawn',
      updated_at = now()
  where id = cancel_need_claim.need_claim_id
  returning * into v_claim;

  -- Notify the need creator (do not notify the claimer who triggered this)
  insert into app_public.need_claim_notification (
    recipient_account_id,
    need_claim_id,
    event_type,
    payload
  )
  select
    n.creator_account_id,
    v_claim.id,
    'claim_withdrawn',
    jsonb_build_object('needId', v_claim.need_id, 'needName', n.title, 'claimerAccountId', v_claim.claimer_account_id)
  from app_public.need n
  where n.id = v_claim.need_id;

  return v_claim;
end;
$$;

comment on function app_public.cancel_need_claim(uuid) is '@name cancelNeedClaim';

grant execute on function app_public.cancel_need_claim(uuid) to identified_account, admin;

commit;