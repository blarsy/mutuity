# Database Functions

This directory stores SQL functions exposed through PostGraphile.

Implemented / planned functions include:
- create_campaign
- add_campaign_moderation_note
- approve_campaign
- create_need
- accept_campaign_need
- reject_campaign_need
- search_needs
- claim_need
- send_claim_message
- mark_claim_messages_read
- settle_need_claim
- admin_list_needs
- admin_list_claims

## Function-only claim/chat writes

Migration 156 removes raw INSERT/UPDATE/DELETE (and administrative table-write
privileges) on claim/chat tables from anonymous, identified_account and admin.
Ordinary reads and dedicated send/read/typing/claim/settlement functions remain.
Generated CRUD may remain in a schema introspected with a privileged connection;
execution by application roles is denied by PostgreSQL grants regardless.

`chat/send_conversation_messages.sql` is the canonical source for
`send_claim_conversation_message` and `send_resource_conversation_message`.
These accept an existing conversation ID, derive the sender from the session,
verify participation without an admin bypass, and insert text/images atomically.
They support threads that do not yet have a claim or bid.

### Production rollout warning

Older mobile builds send messages/images through generated raw CRUD mutations.
They will no longer be able to send chat messages after migration 156. For a
staged rollout, deploy the canonical message functions additively first, release
the updated mobile client, and enforce an appropriate minimum supported app
version before applying the revocations in migration 156. Audit other external
GraphQL consumers for raw claim/chat CRUD before deployment. Migration 156 safely
redefines the same functions when subsequently applied by the normal runner.

Migration 157 (`chat/participant_privacy.sql`) removes resource-chat SELECT admin
bypasses and all obsolete claim/chat write policies. App-role direct reads of the
owner-executed summary view are revoked; use account-filtered list/count functions
instead. No application caller uses direct summary reads. External consumers that
do must migrate to the scoped functions. Dedicated administrative functions and
public listing/moderation policies are unchanged.

## Authorization verification gate

Set `TEST_DATABASE_URL` (preferred) or `DATABASE_URL` explicitly, then use
`npm run guard:admin-boundaries` for read-only catalog verification, or
`npm run test:security-boundaries` for that guard plus row-isolation and verifier
regression tests. Both are root-workspace scripts. The guard exits nonzero on
violations, connection errors or missing configuration, so it can gate CI.

The shared query in [the boundary contract](../verify_admin_privilege_boundaries.sql)
checks effective privileges (including PUBLIC grants and inheritance), exact
function signatures/EXECUTE/security modes, app-role safety, table ownership/RLS,
summary-view access and policy regressions. Catalog checks are not a complete
proof of function behavior; the accompanying participant/recipient tests remain
mandatory. The existing campaign-resource administrative DELETE is explicitly
preserved, not treated as new ordinary-user access.

Run the tests only against a disposable/local test database with migrations
through 157. The fixture connection must own the test objects (or be a test
superuser), be able to SET ROLE, and alter transactional grants/policies for
negative tests. All fixture writes and simulated security regressions roll back,
but negative tests briefly acquire DDL locks; do not run them on production or
concurrently with migrations. The read-only guard itself is suitable for deployed
database checks. No HTTP backend, mobile simulator or new migration is required.

## Full role inheritance assessment (point 5)

After migrations 155-157, inheriting `identified_account` would add only:

- Raw INSERT/UPDATE on `campaign_resource`.
- EXECUTE on `request_account_email_change(text,bigint,bigint)` and
	`confirm_account_email_change(text)`.

The assessment tests apply `GRANT identified_account TO admin WITH INHERIT TRUE,
SET FALSE` inside a rolled-back transaction. Claim/chat raw writes remain denied
and tested participant reads remain isolated. However, campaign-resource raw
UPDATE permits bypassing pending-only triage transitions and retaining stale
decision metadata; it is outside the approved function-based write boundary.
Inheritance would also automatically pick up every future regular-user grant.

**Decision: retain explicit scoped grants for now; no persistent role membership
is deployed.** The remaining gaps described above are resolved by migration
158_campaign_resource_functions_and_admin_email.sql: web/mobile callers now use
link/unlink functions, direct link DML and policies are removed, and admin receives
explicit email-change EXECUTE grants. Effective application table/function grants
now cover those of identified_account without automatic future inheritance.
The membership-separation assertion is intentional until that follow-up work is
approved. Hypothetical inheritance tests require PostgreSQL 16+ and a test
superuser/role-administration connection; all grants and fixtures roll back.

At migration 158, resource linking/unlinking used dedicated functions; migration
166 supersedes that lifecycle as described below. Email request is session-scoped;
confirmation is token-authorized and does not accept a target account ID.

Production must deploy these link functions additively before releasing updated
web/mobile clients, then apply the DML revocations once old clients are gated or
retired. Old raw link/unlink mutations cease working after this migration (the
same staged compatibility requirement as migration 156). No role inheritance is
needed or enabled. Security tests now also exercise admin/regular linking,
unlinking, triage preservation and one-use self-email confirmation with rollback.

## Canonical campaign listing lifecycle

[campaign/listing_submissions.sql](campaign/listing_submissions.sql) is the sole
canonical source for the shared need/resource submission state machine, public
link and accept/reject wrappers, their grants and GraphQL aliases, and the
submission-event/notification trigger function. Keep these definitions together;
do not reload the obsolete per-operation implementations.

The former need/resource accept/reject sources and
[campaign_resource/link_resource.sql](campaign_resource/link_resource.sql) now
contain documentation-only pointers and alias names for contract discovery.
They contain no executable SQL and must not recreate old two-argument triage
functions, unlink behavior, or obsolete write policies. Current decisions require
the expected submission ID; rejection additionally accepts an optional note.
Joining is listing-owner scoped, serialized on the listing, and respects the
24-hour pending replacement window and accepted-until-campaign-end protection.
Migration 166 removes the old resource unlink function and keeps application
table writes function-only.

[../migrations/166_campaign_listing_submissions.sql](../migrations/166_campaign_listing_submissions.sql)
embeds deployment snapshots of this canonical source, need creation, and both
campaign-airdrop issuers. Numbered migrations must contain their own SQL, never
include mutable canonical files with psql include directives. Future canonical
changes require a new migration snapshot rather than changing a deployed one.

## Support reports

Migration 175 creates private, RLS-protected report and rate-lock tables. The
canonical function source is [support/support_reports.sql](support/support_reports.sql);
future changes require a new self-contained migration snapshot. Submissions use
the authenticated account, accept a 1–200 character summary, optional description
of at most 8000 characters, and a JSON object of at most 16384 serialized bytes.
Each account may submit five reports per rolling hour. Every admin, including an
admin submitter, receives a transactional `support_report_created` notification
whose payload contains only `reportId`.

Only admins can list reports; search is case-insensitive literal substring over
summary, description, account name or report ID. Limits default to 50 and clamp
to 1–500; offsets clamp to zero. Results sort by creation time and ID descending.
`total_count` is the filtered count repeated on each returned row; an empty page
has no row from which to read it. Account names are current, not snapshots.
Account anonymization deletes its reports and rate-limit state because free text
can contain identifying information. Callers should not include secrets; an
operational retention policy is still needed for other reports.

## Admin needs and claims listings

Migration 182 adds the read-only `admin_list_needs` and `admin_list_claims`
functions; migration 183 adds full filtered counts for pagination. Their
canonical definitions live in [admin/admin_listing_lists.sql](admin/admin_listing_lists.sql).
Only admins can execute them. Needs include inactive and expired rows and search
only by need title or creator name. Claims include every status and search by
claimer name, need creator name, or need title. The row-level `total_count`
reflects all matching records before pagination; no admin mutations are
provided.
