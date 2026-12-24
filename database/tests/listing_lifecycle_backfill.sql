\set ON_ERROR_STOP on
-- DESTRUCTIVE FIXTURES: run only on a disposable database migrated through 186.
insert into app_public.account (id, external_subject, display_name, activation_verified_at)
values ('00000000-0000-0000-0000-000000000201', 'deleted-legacyfixture', 'Deleted account', now()),
       ('00000000-0000-0000-0000-000000000202', 'backfill-viewer', 'Viewer', now());
insert into app_private.account_identity (account_id, provider, provider_subject, provider_email, provider_email_verified)
values ('00000000-0000-0000-0000-000000000201', 'google', 'backfill-social', 'backfill@example.com', true);
insert into app_public.need (id, creator_account_id, title, intensity, is_active, expires_at)
values ('10000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000201', 'Legacy active', 'sharing', true, now() - interval '1 day'),
       ('10000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000201', 'Legacy inactive', 'sharing', false, null);
insert into app_public.need_claim (id, need_id, claimer_account_id)
values ('30000000-0000-0000-0000-000000000201', '10000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000202'),
       ('30000000-0000-0000-0000-000000000202', '10000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000202');
insert into app_public.resource (id, creator_account_id, title, intensity)
values ('20000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000201', 'Legacy resource', 'sharing');

\ir ../migrations/187_listing_soft_delete_and_expiry.sql

do $$ begin
  if exists (select 1 from app_public.need where creator_account_id = '00000000-0000-0000-0000-000000000201' and is_active)
    or exists (select 1 from app_public.resource where creator_account_id = '00000000-0000-0000-0000-000000000201' and is_active)
    or exists (select 1 from app_public.need_claim where id in ('30000000-0000-0000-0000-000000000201', '30000000-0000-0000-0000-000000000202') and status <> 'declined')
    or exists (select 1 from app_private.account_identity where account_id = '00000000-0000-0000-0000-000000000201')
    or app_private.is_account_email_verified('00000000-0000-0000-0000-000000000201') then
    raise exception 'deleted account backfill failed';
  end if;
end $$;
set role anonymous;
select set_config('jwt.claims.role', 'anonymous', false), set_config('jwt.claims.account_id', '', false);
do $$ begin
  if app_public.public_account_state('00000000-0000-0000-0000-000000000201') <> 'DELETED'
    or app_public.public_listing_state('need', '10000000-0000-0000-0000-000000000201') is distinct from 'UNAVAILABLE'
    or exists (select 1 from app_public.account where id = '00000000-0000-0000-0000-000000000201') then
    raise exception 'backfilled account is exposed';
  end if;
end $$;
reset role;