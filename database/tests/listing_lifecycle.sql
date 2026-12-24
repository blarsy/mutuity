\set ON_ERROR_STOP on
-- Run against a disposable migrated database as its owner/superuser.
begin;
insert into app_public.account (id, external_subject, display_name, activation_verified_at)
values
  ('00000000-0000-0000-0000-000000000101', 'lifecycle-owner', 'Owner', now()),
  ('00000000-0000-0000-0000-000000000102', 'lifecycle-viewer', 'Viewer', now()),
  ('00000000-0000-0000-0000-000000000103', 'lifecycle-unverified', 'Unverified', null),
  ('00000000-0000-0000-0000-000000000104', 'lifecycle-deleting', 'Deleting', now());
insert into app_private.account_identity (account_id, provider, provider_subject, provider_email, provider_email_verified)
values ('00000000-0000-0000-0000-000000000104', 'google', 'lifecycle-social', 'lifecycle@example.com', true);

insert into app_public.need (id, creator_account_id, title, intensity, is_active, expires_at, image_urls)
values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000101', 'Expired worker need', 'sharing', true, now() - interval '1 hour', array['https://example.com/n.png']),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000101', 'Explicit expired deletion', 'sharing', true, now() - interval '1 hour', '{}'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000101', 'Legacy inactive', 'sharing', false, now() - interval '1 day', '{}'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000103', 'Unverified inactive', 'sharing', false, null, '{}'),
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000104', 'Account deleted need', 'sharing', true, null, '{}'),
  ('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000104', 'Legacy stranded claim', 'sharing', false, null, '{}'),
  ('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000103', 'Unverified active', 'sharing', true, null, '{}');
insert into app_public.resource (id, creator_account_id, title, intensity, is_active, image_urls)
values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000101', 'Deleted resource', 'sharing', false, '{}'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000104', 'Account deleted resource', 'sharing', true, array['https://example.com/r.png']),
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000101', 'Expired resource', 'sharing', true, '{}'),
  ('20000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000103', 'Unverified resource', 'sharing', true, '{}'),
  ('20000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000103', 'Unverified inactive resource', 'sharing', false, '{}'),
  ('20000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000103', 'Unverified expired resource', 'sharing', true, '{}');
update app_public.resource set expires_at = now() - interval '1 minute'
where id in ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000006');
insert into app_public.need_claim (id, need_id, claimer_account_id) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000102'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000102'),
  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000102'),
  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000102');
insert into app_public.claim_conversation (need_id, creator_account_id, claimer_account_id)
values ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000102'),
       ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000104', '00000000-0000-0000-0000-000000000102');

set local role identified_account;
select set_config('jwt.claims.role', 'identified_account', true), set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000101', true);
do $$ begin
  begin
    update app_public.need set expiry_processed_at = now() where id = '10000000-0000-0000-0000-000000000001';
    raise exception 'checkpoint update unexpectedly allowed';
  exception when raise_exception then
    if sqlerrm <> 'Expiry checkpoint is managed by the server' then raise; end if;
  end;
  if has_function_privilege(current_user, 'app_private.expire_overdue_needs_and_claims()', 'execute')
    or has_function_privilege(current_user, 'app_private.decline_open_claims_on_need(uuid,text)', 'execute')
    or has_table_privilege(current_user, 'app_public.need', 'delete')
    or has_table_privilege(current_user, 'app_public.resource', 'delete') then
    raise exception 'application role has privileged lifecycle permissions';
  end if;
end $$;
-- Deleting an already expired need must decline, not silently strand, claims.
update app_public.need set is_active = false where id = '10000000-0000-0000-0000-000000000002';
do $$ begin
  if not exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000002') then
    raise exception 'creator lost deleted listing';
  end if;
end $$;
reset role;
do $$ begin
  if (select status from app_public.need_claim where id = '30000000-0000-0000-0000-000000000002') <> 'declined' then
    raise exception 'expired explicit deletion did not decline claim';
  end if;
end $$;
select * from app_private.expire_overdue_needs_and_claims();
do $$ begin
  if not exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000001' and is_active and expiry_processed_at is not null)
    or (select status from app_public.need_claim where id = '30000000-0000-0000-0000-000000000001') <> 'expired'
    or (select expired_need_count from app_private.expire_overdue_needs_and_claims()) <> 0 then
    raise exception 'expiry processing failed or repeated';
  end if;
end $$;

set local role anonymous;
select set_config('jwt.claims.role', 'anonymous', true), set_config('jwt.claims.account_id', '', true);
do $$ begin
  if not exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000001') then
    raise exception 'expired active need not public';
  end if;
  if exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000002')
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000001') is distinct from 'ACTIVE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000002') is distinct from 'ACTIVE'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000002') is distinct from 'DELETED'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000003') is distinct from 'DELETED'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000001') is distinct from 'DELETED'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000004') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000007') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000003') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000004') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000005') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000006') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000099') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('invalid', '10000000-0000-0000-0000-000000000003') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state(null, null) is distinct from 'UNAVAILABLE'
    or exists (select 1 from app_public.resource where id in ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003'))
    or exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000007')
    or exists (select 1 from app_public.resource where id in ('20000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000006'))
    or app_public.public_account_state('00000000-0000-0000-0000-000000000101') <> 'ACTIVE'
    or app_public.public_account_state('00000000-0000-0000-0000-000000000103') is not null then
    raise exception 'public state or RLS mismatch';
  end if;
end $$;

set local role identified_account;
select set_config('jwt.claims.role', 'identified_account', true), set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000103', true);
do $$ begin
  if not exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000004')
    or not exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000007')
    or not exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000004')
    or not exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000005')
    or not exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000006')
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000004') is distinct from 'DELETED'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000007') is distinct from 'ACTIVE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000004') is distinct from 'ACTIVE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000005') is distinct from 'DELETED'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000006') is distinct from 'ACTIVE' then
    raise exception 'unverified owner visibility or public state mismatch';
  end if;
end $$;
select set_config('jwt.claims.role', 'identified_account', true), set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000101', true);
do $$ begin
  if app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000001') is distinct from 'DELETED'
    or not exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000001')
    or not exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000003')
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000003') is distinct from 'ACTIVE' then
    raise exception 'verified owner lost expired inactive resource';
  end if;
end $$;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000102', true);
do $$ begin
  if app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000001') is distinct from 'DELETED'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000003') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000004') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000007') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000004') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000005') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000006') is distinct from 'UNAVAILABLE'
    or exists (select 1 from app_public.resource where id in ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000006'))
    or exists (select 1 from app_public.need where id in ('10000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000007')) then
    raise exception 'nonowner state or deleted resource isolation mismatch';
  end if;
end $$;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000101', true);
update app_public.need set expires_at = now() + interval '1 day' where id = '10000000-0000-0000-0000-000000000001';
do $$ begin
  if (select expiry_processed_at from app_public.need where id = '10000000-0000-0000-0000-000000000001') is not null then
    raise exception 'rescheduling did not clear checkpoint';
  end if;
end $$;
update app_public.need set expires_at = now() - interval '1 minute' where id = '10000000-0000-0000-0000-000000000001';
reset role;
do $$ begin
  if (select expired_need_count from app_private.expire_overdue_needs_and_claims()) <> 1 then
    raise exception 'rescheduled need was not reprocessed';
  end if;
end $$;

set local role identified_account;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000101', true);
update app_public.need set is_active = false where id = '10000000-0000-0000-0000-000000000001';
update app_public.need set is_active = true where id = '10000000-0000-0000-0000-000000000001';
do $$ begin
  if (select expiry_processed_at from app_public.need where id = '10000000-0000-0000-0000-000000000001') is not null then
    raise exception 'reactivation did not clear checkpoint';
  end if;
end $$;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000102', true);
do $$ begin
  if exists (select 1 from app_public.list_chat_conversations() where context_id = '10000000-0000-0000-0000-000000000002') then
    raise exception 'chat leaks deleted listing';
  end if;
end $$;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000104', true);
select app_public.delete_my_account();
reset role;
do $$ begin
  if exists (select 1 from app_public.need where creator_account_id = '00000000-0000-0000-0000-000000000104' and is_active)
    or exists (select 1 from app_public.resource where creator_account_id = '00000000-0000-0000-0000-000000000104' and is_active)
    or exists (select 1 from app_private.account_identity where account_id = '00000000-0000-0000-0000-000000000104')
    or exists (select 1 from app_public.need_claim where id in ('30000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000004') and status <> 'declined') then
    raise exception 'account deletion did not deactivate listings and claims';
  end if;
end $$;
set local role identified_account;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000102', true);
do $$ begin
  if exists (select 1 from app_public.account where id = '00000000-0000-0000-0000-000000000104')
    or exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000005')
    or exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000002')
    or app_public.public_account_state('00000000-0000-0000-0000-000000000104') <> 'DELETED'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000005') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000002') is distinct from 'UNAVAILABLE'
    or exists (select 1 from app_public.list_chat_conversations() where context_id = '10000000-0000-0000-0000-000000000005')
    or app_public.count_chat_conversations() <> (select count(*) from app_public.list_chat_conversations()) then
    raise exception 'deleted-account isolation failed';
  end if;
end $$;
select set_config('jwt.claims.account_id', '00000000-0000-0000-0000-000000000104', true);
do $$ begin
  if app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000005') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000002') is distinct from 'UNAVAILABLE' then
    raise exception 'deleted creator must not receive owner states';
  end if;
  begin
    perform app_public.publish_resource(title => 'Forbidden', intensity => 'sharing', is_product => true,
      resource_id => '20000000-0000-0000-0000-000000000002');
    raise exception 'stale session edited deleted account listing';
  exception when raise_exception then
    if sqlerrm <> 'Listing is unavailable' then raise; end if;
  end;
end $$;
set local role admin;
select set_config('jwt.claims.role', 'admin', true);
do $$ begin
  if not exists (select 1 from app_public.account where id = '00000000-0000-0000-0000-000000000104')
    or not exists (select 1 from app_public.need where id = '10000000-0000-0000-0000-000000000005')
    or not exists (select 1 from app_public.resource where id = '20000000-0000-0000-0000-000000000002')
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000005') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000002') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000007') is distinct from 'UNAVAILABLE'
    or app_public.public_listing_state('resource', '20000000-0000-0000-0000-000000000003') is distinct from 'UNAVAILABLE' then
    raise exception 'admin visibility was lost';
  end if;
end $$;
rollback;