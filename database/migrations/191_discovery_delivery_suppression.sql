begin;

-- Worker-only checks. Unknown or malformed discovery references fail closed;
-- other event categories are deliberately unaffected.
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
    );
  end if;
  return exists (
    select 1 from app_public.need n
    join app_public.account a on a.id = n.creator_account_id
    where n.id = v_id::uuid and n.is_active
      and coalesce(n.expires_at > now(), true)
      and a.external_subject not like 'deleted-%'
  );
end;
$$;

create or replace function app_private.invalid_discovery_digest_item_ids(p_account_id uuid, p_item_ids uuid[])
returns uuid[] language sql stable security definer
set search_path = pg_catalog, app_private
as $$
  select coalesce(array_agg(i.id), '{}'::uuid[])
  from (select distinct unnest(coalesce(p_item_ids, '{}'::uuid[])) as id) i
  left join app_private.delivery_digest_item d on d.id = i.id and d.account_id = p_account_id
  where d.id is null or d.broadcasted_at is not null
    or not app_private.discovery_delivery_valid(d.event_category, d.payload -> 'data');
$$;

-- Called during digest generation, so invalid rows cannot be regenerated forever.
create or replace function app_private.suppress_invalid_discovery_digest_items(p_account_id uuid, p_item_ids uuid[])
returns uuid[] language plpgsql security definer
set search_path = pg_catalog, app_private
as $$
declare v_invalid uuid[];
begin
  v_invalid := app_private.invalid_discovery_digest_item_ids(p_account_id, p_item_ids);
  update app_private.delivery_digest_item d set broadcasted_at = now(), broadcast_mail_id = null
  where d.account_id = p_account_id and d.id = any(v_invalid) and d.broadcasted_at is null;
  return v_invalid;
end;
$$;

-- The check and the invalid-item/mail transitions commit together. Valid items
-- remain pending, allowing a later digest tick to render a clean message.
create or replace function app_private.suppress_invalid_discovery_digest_mail(p_mail_id uuid)
returns boolean language plpgsql security definer
set search_path = pg_catalog, app_private
as $$
declare
  v_mail app_private.mail_outbox%rowtype;
  v_ids uuid[] := '{}'::uuid[];
  v_invalid uuid[];
  v_entry jsonb;
  v_snapshot jsonb;
  v_id_text text;
  v_bad_metadata boolean := false;
begin
  select * into v_mail from app_private.mail_outbox m
  where m.id = p_mail_id and m.mail_kind = 'notification_digest' and m.status = 'processing'
  for update;
  if not found then raise exception 'Digest mail is not processing'; end if;

  if jsonb_typeof(v_mail.metadata -> 'digest_item_ids') is distinct from 'array'
    or jsonb_typeof(v_mail.metadata -> 'digest_items') is distinct from 'array' then
    v_bad_metadata := true;
  else
    for v_entry in select value from jsonb_array_elements(v_mail.metadata -> 'digest_item_ids') loop
      v_id_text := v_entry #>> '{}';
      if jsonb_typeof(v_entry) <> 'string' or v_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_bad_metadata := true;
      else
        v_ids := array_append(v_ids, v_id_text::uuid);
      end if;
    end loop;
    if cardinality(v_ids) = 0 or cardinality(v_ids) <> jsonb_array_length(v_mail.metadata -> 'digest_items')
      or cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
      v_bad_metadata := true;
    end if;
    for v_snapshot in select value from jsonb_array_elements(v_mail.metadata -> 'digest_items') loop
      v_id_text := v_snapshot ->> 'id';
      if v_id_text is null or v_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        v_bad_metadata := true;
      elsif not (v_id_text::uuid = any(v_ids)) or not exists (
        select 1 from app_private.delivery_digest_item d
        where d.id = v_id_text::uuid and d.account_id = v_mail.account_id
          and d.event_category = v_snapshot ->> 'event_category' and d.payload = v_snapshot -> 'payload'
      ) then
        v_bad_metadata := true;
      end if;
    end loop;
    if (select count(distinct value ->> 'id') from jsonb_array_elements(v_mail.metadata -> 'digest_items')) <> cardinality(v_ids) then
      v_bad_metadata := true;
    end if;
  end if;

  v_invalid := app_private.invalid_discovery_digest_item_ids(v_mail.account_id, v_ids);
  if not v_bad_metadata and cardinality(v_invalid) = 0 then return false; end if;

  update app_private.delivery_digest_item d set broadcasted_at = now(), broadcast_mail_id = null
  where d.account_id = v_mail.account_id and d.id = any(v_invalid) and d.broadcasted_at is null;
  update app_private.mail_outbox set status = 'skipped', provider_message_id = null,
    failure_reason = 'Digest suppressed: invalid discovery item or metadata',
    attempts = attempts + 1, last_attempt_at = now(), sent_at = now(), updated_at = now()
  where id = p_mail_id;
  return true;
end;
$$;

revoke all on function app_private.discovery_delivery_valid(text,jsonb),
  app_private.invalid_discovery_digest_item_ids(uuid,uuid[]),
  app_private.suppress_invalid_discovery_digest_items(uuid,uuid[]),
  app_private.suppress_invalid_discovery_digest_mail(uuid)
  from public, anonymous, identified_account, admin;

commit;