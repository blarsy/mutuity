\set ON_ERROR_STOP on
-- Run only against a disposable database migrated through 191, as its owner.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  recipient_id uuid := gen_random_uuid();
  need_id uuid := gen_random_uuid();
  resource_id uuid := gen_random_uuid();
  need_item uuid;
  resource_item uuid;
  chat_item uuid;
  mail_id uuid;
  regenerated_id uuid;
  ids uuid[];
  snapshot jsonb;
  suppressed boolean;
  invalid_ids uuid[];
begin
  insert into app_public.account(id, external_subject, display_name, activation_verified_at)
  values (owner_id, 'discovery-owner-' || owner_id::text, 'Owner', now()),
         (recipient_id, 'discovery-recipient-' || recipient_id::text, 'Recipient', now());
  insert into app_private.account_credential(account_id, login_identifier, password_hash, role_name, is_active, email_verified_at)
  values (recipient_id, recipient_id::text || '@example.com', 'test-hash', 'identified_account', true, now());
  insert into app_public.need(id, creator_account_id, title, intensity, is_active, image_urls)
  values (need_id, owner_id, 'Private need', 'sharing', true, '{}');
  insert into app_public.resource(id, creator_account_id, title, intensity, is_active, image_urls)
  values (resource_id, owner_id, 'Resource', 'sharing', true, '{}');
  insert into app_public.account_delivery_preference(account_id, event_category, delivery_strategy, summary_frequency_days)
  select recipient_id, category, 'email_summary', 1
  from unnest(array['new_need_added', 'new_resource_added', 'new_chat_message_received']) category;

  if not app_private.discovery_delivery_valid('new_need_added', jsonb_build_object('need_id', need_id))
    or not app_private.discovery_delivery_valid('new_resource_added', jsonb_build_object('resource_id', resource_id))
    or app_private.discovery_delivery_valid('new_need_added', '{"need_id":"not-a-uuid"}')
    or app_private.discovery_delivery_valid('new_resource_added', '{}')
    or not app_private.discovery_delivery_valid('new_chat_message_received', '{}') then
    raise exception 'discovery validation failed';
  end if;

  need_item := app_private.queue_delivery_digest_item(recipient_id, 'new_need_added',
    jsonb_build_object('title', 'Private need', 'data', jsonb_build_object('need_id', need_id)));
  resource_item := app_private.queue_delivery_digest_item(recipient_id, 'new_resource_added',
    jsonb_build_object('title', 'Resource', 'data', jsonb_build_object('resource_id', resource_id)));
  chat_item := app_private.queue_delivery_digest_item(recipient_id, 'new_chat_message_received',
    '{"title":"Chat","data":{}}');
  ids := array[need_item, resource_item, chat_item];
  select jsonb_agg(jsonb_build_object('id', d.id, 'event_category', d.event_category,
    'payload', d.payload, 'created_at', d.created_at)) into snapshot
  from app_private.delivery_digest_item d where d.id = any(ids);
  mail_id := app_private.queue_notification_digest_mail(recipient_id, 'recipient@example.com',
    'Digest', 'Private need, resource and chat', '<p>Digest</p>', 'en',
    jsonb_build_object('digest_item_ids', ids, 'digest_items', snapshot));
  if mail_id is null or app_private.queue_notification_digest_mail(recipient_id, 'recipient@example.com',
    'Digest', 'text', 'html', 'en', '{}') is not null then
    raise exception 'pending mail idempotency failed';
  end if;
  update app_private.mail_outbox set status = 'processing' where id = mail_id;
  if app_private.queue_notification_digest_mail(recipient_id, 'recipient@example.com',
    'Digest', 'text', 'html', 'en', '{}') is not null then
    raise exception 'processing mail idempotency failed';
  end if;
  update app_public.need set is_active = false where id = need_id;
  suppressed := app_private.suppress_invalid_discovery_digest_mail(mail_id);
  if not suppressed
    or (select status from app_private.mail_outbox where id = mail_id) <> 'skipped'
    or (select broadcasted_at is null from app_private.delivery_digest_item where id = need_item)
    or exists (select 1 from app_private.delivery_digest_item where id in (resource_item, chat_item) and broadcasted_at is not null) then
    raise exception 'mixed digest suppression lost valid items';
  end if;
  if app_private.suppress_invalid_discovery_digest_items(recipient_id, array[resource_item, chat_item]) <> '{}'::uuid[] then
    raise exception 'valid items should regenerate';
  end if;
  select p.item_ids, p.items into ids, snapshot
  from app_private.get_pending_delivery_digest_accounts(now() + interval '2 days', 500) p
  where p.account_id = recipient_id;
  if ids is null or cardinality(ids) <> 2 or not (resource_item = any(ids)) or not (chat_item = any(ids))
    or need_item = any(ids) then
    raise exception 'next digest tick did not retain exactly the unrelated pending items';
  end if;
  regenerated_id := app_private.queue_notification_digest_mail(recipient_id, 'recipient@example.com',
    'Digest', 'Resource and chat', '<p>Digest</p>', 'en',
    jsonb_build_object('digest_item_ids', ids, 'digest_items', snapshot));
  if regenerated_id is null then raise exception 'skipped digest blocked regeneration'; end if;
  update app_private.mail_outbox set status = 'processing' where id = regenerated_id;
  if app_private.suppress_invalid_discovery_digest_mail(regenerated_id) then
    raise exception 'clean regenerated digest unexpectedly suppressed';
  end if;
  update app_private.mail_outbox set status = 'failed' where id = regenerated_id;
  regenerated_id := app_private.queue_notification_digest_mail(recipient_id, 'recipient@example.com',
    'Digest', 'text', 'html', 'en', '{}');
  if regenerated_id is null then
    raise exception 'failed digest blocked regeneration';
  end if;
  update app_private.mail_outbox set status = 'processing' where id = regenerated_id;
  suppressed := app_private.suppress_invalid_discovery_digest_mail(regenerated_id);
  if not suppressed
    or exists (select 1 from app_private.delivery_digest_item where id in (resource_item, chat_item) and broadcasted_at is not null) then
    raise exception 'malformed metadata did not fail closed without losing valid items';
  end if;

  if app_private.discovery_delivery_valid('new_need_added', jsonb_build_object('need_id', need_id)) then
    raise exception 'deleted need accepted';
  end if;
  update app_public.resource set expires_at = now() - interval '1 minute' where id = resource_id;
  if app_private.discovery_delivery_valid('new_resource_added', jsonb_build_object('resource_id', resource_id)) then
    raise exception 'expired resource accepted';
  end if;
  update app_public.resource set expires_at = null where id = resource_id;
  update app_public.account set external_subject = 'deleted-' || owner_id::text where id = owner_id;
  if app_private.discovery_delivery_valid('new_resource_added', jsonb_build_object('resource_id', resource_id)) then
    raise exception 'deleted creator accepted';
  end if;
  invalid_ids := app_private.suppress_invalid_discovery_digest_items(recipient_id, array[resource_item, chat_item]);
  if not (resource_item = any(invalid_ids))
    or (select broadcasted_at is null from app_private.delivery_digest_item where id = resource_item)
    or (select broadcasted_at is not null from app_private.delivery_digest_item where id = chat_item) then
    raise exception 'generation-time suppression failed';
  end if;
  if has_function_privilege('identified_account', 'app_private.suppress_invalid_discovery_digest_mail(uuid)', 'execute')
    or has_function_privilege('anonymous', 'app_private.discovery_delivery_valid(text,jsonb)', 'execute') then
    raise exception 'worker helper accessible to app roles';
  end if;
end $$;
rollback;