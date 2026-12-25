# Release runbook

This document defines how to roll out Mutuity across its four artifacts: the
**backend** (Postgres schema/migrations + PostGraphile server + Graphile worker),
the **website** (frontend/Next.js), and the **mobile app** (Expo / iOS + Android),
plus the combined "everything" upgrade.

## Version model

The mobile app has a server-authoritative **minimum version floor**:

- Source of truth: `app_private.app_version_policy` (migration
  `153_app_version_policy.sql`), one row with `min_ios_semver` and
  `min_android_semver`.
- Exposed via `GET /health` → `appVersionPolicy` (used by the app at boot) and the
  `appVersionPolicy` GraphQL query.
- The backend enforces the floor on `/graphql`: any request carrying an
  `x-app-version` header **below** the floor for its `x-app-platform` gets an
  `APP_UPDATE_REQUIRED` GraphQL error. Requests without the headers (web,
  tooling) are unaffected.
- The mobile app sends `x-app-version` / `x-app-platform` on every request and
  shows the `UpdateRequiredScreen` when `getAppVersionStatus(current, minimum)`
  reports an update is required. The bundled `MINIMUM_SUPPORTED_APP_VERSION` is
  only a first-boot fallback.
- Two floor surfaces exist and must stay in sync:
  - `GET /health` → `appVersionPolicy` — the **bootstrap** source, a plain
    REST GET never subject to the GraphQL gate, so a too-old client can always
    learn the floor (`mobile-app/src/services/app/versionGate.ts`).
  - `appVersionPolicy` GraphQL query — the programmatic/consistency source
    (`mobile-app/src/services/graphql/appVersionPolicy.ts`). It cannot be the
    bootstrap mechanism for a too-old client, because the gate blocks that
    request before the query resolves.

Because an already-shipped binary cannot be edited, **any** breaking change that
depends on a newer app must raise the floor **in the same migration** that
introduces the break, after compatible versions are available to users on both
stores. The floor is a client-compatibility measure, not an authorization
boundary: missing or unrecognized version/platform headers bypass the gate,
and a policy lookup failure falls back to `0.0.0`. Each backend process caches
the policy for up to 30 seconds. Plan for those gaps separately.

## Hard stop: listing-deletion rollout (migration 187)

**Do not deploy the current migration 187 to a shared environment with mobile
clients until compatible mobile releases are available on both stores and can
no longer issue the hard-delete mutations.** The current migration does not
raise the mobile version floor, so it remains blocked even after store release
until a reviewed migration plan also provides the atomic floor update. A floor
alone is not a substitute for releasing the compatible apps and addressing
clients that bypass the version gate.
Isolated disposable testing is separate from deployment. No deployment or store
availability is asserted here.

The current [migration 187](database/migrations/187_listing_soft_delete_and_expiry.sql)
is one transaction: it introduces `publicAccountState` and `publicListingState`,
but also revokes table `DELETE` from `PUBLIC`, `anonymous`,
`identified_account` and `admin` for needs and resources, and drops the resource
delete policy. Older mobile builds using `deleteNeedById` or
`deleteResourceById` may fail due to privileges or a changed GraphQL schema.
The current mobile operations with those *operation names* instead call
`updateNeedById` / `updateResourceById` with `isActive: false`; verify the
actual shipped binaries rather than assuming a name proves compatibility. New
mobile and web detail flows query the new state scalars, so they cannot safely be
shipped against a backend that does not expose them. Migration 187 cannot be
used as an additive-first deployment as written.

**Recommendation: prepare and test a two-phase migration split; it is not
implemented here.** Phase A must be genuinely backward compatible and expose
the scalar contracts and all their necessary dependencies without revoking old
hard deletes, dropping their policies, or inadvertently breaking existing
clients. Audit the other changes in 187 and dependent later migrations rather
than assuming they are additive. During this temporary coexistence period old
clients can still physically delete rows and lose associated history; explicitly
accept that risk, or stop and do not roll out until another safe design exists.
Phase B later revokes hard deletes, applies the remaining lifecycle changes and
sets both platform floors atomically. Preserve migration history: first audit
which environments have applied 187 and coordinate an ordered, consistent
release migration chain. Never rewrite a migration already applied anywhere,
manually mark it applied, skip it, or assume a later-numbered migration can run
before it. If 187 is already applied in an environment, reconcile that history
with an explicit reviewed forward plan; do not pretend the split has occurred.

Proposed order, only after the split and its compatibility tests are ready:

1. **Phase A:** deploy the reviewed additive schema/backend and restart
   PostGraphile. Confirm both state scalars work and test both old hard-delete
   operations through the actual GraphQL endpoint under their real roles,
   preserving their pre-phase permissions and behavior rather than granting
   access that did not exist. Test old mobile, new mobile and web; verify
   security/RLS and worker behavior. Do this independently in review and
   production, with backups and a rollback plan.
2. Build the compatible iOS and Android binaries, test the exact candidates on
   review, obtain approval and verify Phase A is in production. Promote the
   candidate route to production before making the binaries available, then
   release them on **both** stores. Confirm the production-routed binaries can
   sign in, display public details, and soft-delete both listing kinds. Wait for
   distribution/adoption as planned; phased rollout alone does not remove old
   binaries. Deploy the compatible website only after Phase A.
3. **Phase B:** only when the compatible versions are actually obtainable on
   both platforms, the support/update plan is ready, and remaining old or
   unversioned clients are accounted for, deploy the reviewed revocation with
   the corresponding iOS and Android floors in the same transaction. Coordinate
   backend refresh and allow for the per-process floor cache; test both old and
   new versions through the public endpoint. Old properly versioned clients
   should receive `APP_UPDATE_REQUIRED`, and new clients must still work.
   Missing/invalid headers, policy failures, already-running sessions and direct
   DB access require explicit handling; revoked privileges remain the DB
   enforcement, and incompatible callers may receive errors rather than an
   update screen. Do not promise zero disruption.

Rehearse recovery for each phase against a representative database. Rolling
back application images does not undo migrations, restore physically deleted
history, or guarantee an older app works with the new schema. Do not re-grant
hard deletes as an improvised rollback; use a reviewed forward fix or a tested
backup recovery plan, accounting for writes made since the backup.

The standard deployment script runs **all pending migrations**, even for a
frontend-only update. Do not run it on a checkout containing the unsplit 187
against an affected shared environment, or rely on service selection to defer
it. Phase A requires a deliberately prepared, reviewed release chain; later
migrations must not silently pull in Phase B.

### Worker permissions and verification

Migration 187 also revokes `PUBLIC` and app-role execution of
`app_private.expire_overdue_needs_and_claims()` and
`app_private.decline_open_claims_on_need(uuid,text)`. The `expire_needs` worker
directly calls the former using its `DATABASE_URL`; registration or a running
container alone does not prove execution rights. Determine the actual worker
login and effective role in each environment: the supplied production Compose
configuration uses `POSTGRES_USER`, but deployments may override it. Before
cutover, verify schema `USAGE` and effective function `EXECUTE` for that worker,
including inherited privileges and ownership. If needed, provision only the
necessary worker-specific access in a separately reviewed migration; do not
restore `PUBLIC` or app-role access. The helper is called inside definer
functions, so verify their owners' effective rights rather than granting the
worker direct helper access by default.

New-resource and new-need email summaries render listing cards and absolute
links using `MAIL_WEB_APP_URL`. Set it to the environment's public HTTPS site
origin, using a host covered by the app's Universal Link association file; the
generated paths are `/app/resources/<id>`, `/app/needs/<id>`, and
`/app/accounts/<id>`. Test and review may keep `MAIL_DELIVERY_ENABLED=false`:
the worker still renders and stores digest HTML in the mail outbox for the admin
mail-content view, but no provider delivery occurs. Images are optional and may
be hidden by email clients; the linked title and creator name remain available.

In a disposable representative database, exercise the scheduled need-expiry
task as the actual worker role and verify checkpointing, claim status and
notifications, including an idempotent retry. Also check the resource-bid
notification worker's effective permissions and run its cancellation/refund
path: resource soft deletion relies on that asynchronous task. Verify expected
task logs, failures and backlog after each phase; do not trigger production
data-changing jobs merely as permission probes. Keep worker-specific grants,
job scheduling and monitoring in the release and rollback plans.

## Tope-là 0.13 → 1.0 production cutover

The shipped 0.13 app does not understand `/health` or `APP_UPDATE_REQUIRED`.
At startup it POSTs `query GetMinimumClientVersion { getMinimumClientVersion }`
to `https://www.tope-la.com/v0_13/graphql`. The isolated retirement endpoint
returns HTTP 200 with `{"data":{"getMinimumClientVersion":"1.0.0"}}`, causing
the existing app to show its mandatory-update screen and store button.

- Deploy the backend **and** the production Caddyfile at cutover. The test
   Caddyfile exposes the same endpoint for testing; review version routing is
   unchanged. Do not redirect this URL to the website or the modern GraphQL API.
- The endpoint is intentionally independent of database/session availability,
   needs no authentication or app-version headers, and sends `Cache-Control:
   no-store`. The retirement floor stays at `1.0.0`, independently of future
   per-platform version-policy changes.
- Legacy client-log mutations are acknowledged and discarded. Other legacy
   operations receive GraphQL errors; no old sessions or business writes are
   supported, and nothing is forwarded to the current API.
- Make the replacement downloadable in **both existing store listings** before
   activation (Android `com.topela`, iOS store ID `6470202780`); verify signing,
   upgrade eligibility and each platform's store button on real 0.13 installs.
- Test both logged-out and previously logged-in 0.13 installs against the new
   stack. Cold startup should show the update screen after the splash (at least
   three seconds). An already-running/backgrounded app does not recheck until
   restarted. Offline/failed version checks fail open in the old binary.
- Keep this small endpoint available for dormant installations after cutover.
   Verify the exact public URL returns the successful GraphQL response above,
   not HTML, a redirect or an `APP_UPDATE_REQUIRED` error.

## Build-first server deployments

For test, review, and production application updates, use the same build-first
entry point from the repository root:

```bash
bash scripts/deploy-stack.sh test
bash scripts/deploy-stack.sh review
bash scripts/deploy-stack.sh prod
```

Run only the command for the intended environment. The script uses the existing
`mutuity-<environment>` Compose project, `docker-compose.prod.yml`, and
`.env.<environment>`. It does not discover/rename a custom existing project:
confirm your deployment uses these names before adopting it. Keep the checkout
and environment file unchanged throughout a deployment.

The sequence is: validate configuration without printing secrets, build **all
selected images while the old containers run**, start PostgreSQL if needed
without recreating it, wait for DB health, migrate, replace selected application
containers with `--no-build --no-deps --force-recreate`, then check readiness.
Explicit recreation refreshes PostGraphile even for SQL-only releases. A build failure
never starts migrations or replaces containers. There is no preliminary `stop`
or `down`, no orphan removal, and no ingress/routing change. Do not separately
apply a breaking migration before invoking the script.

Select services for a smaller update (all three are the default):

```bash
bash scripts/deploy-stack.sh review backend worker
bash scripts/deploy-stack.sh prod frontend
```

Always select **both backend and worker** after shared backend/worker code changes.
Migrations run even for a frontend-only update, so use a release checkout with
no unrelated pending migrations. After SQL/schema changes, select backend too:
PostGraphile does not watch the production schema. The script never substitutes
for store approval, version-floor planning, or candidate promotion.

### Requirements, caching, and recovery

- Requires Bash, Docker Compose v2 and BuildKit (enabled by the script); cache
   mounts in the Dockerfiles require BuildKit even for manual builds.
- Builds are serial by default (`COMPOSE_PARALLEL_LIMIT=1`) to reduce competition
   with live requests and PostgreSQL on small servers. This does not impose a
   CPU/RAM limit on an individual build. More capacity or off-host builds may
   still be needed if compiling makes the running application unresponsive.
- npm downloads and Next.js compiler cache persist in the local BuildKit cache.
   Do not routinely prune builder caches between deployments. Dependency layers
   are independent of frontend public build arguments, including release IDs.
   Root build tooling is retained, but unrelated backend dependencies are no
   longer installed in frontend images. Generated/mobile artifacts are excluded
   from the build context.
- Backend/frontend readiness uses their existing container healthchecks. The
   worker has no healthcheck: only its running state is checked; verify registered
   tasks/logs separately. `DEPLOY_READINESS_TIMEOUT_SECONDS` defaults to 180 per
   wait phase. Public ingress, GraphQL/WebSocket and OAuth still need smoke tests.
- An atomic temporary-directory lock prevents concurrent invocations for the
   same checkout/environment. Manual Compose commands and other checkouts do not
   share that lock. An untrappable kill can leave it behind: remove only the exact
   lock reported by the script, after confirming no deployment remains active.
- On migration/cutover/readiness failure, the script stops without attempting a
   database rollback or stopping healthy services. Inspect status and logs using
   the same project/env arguments. Migration failures can leave earlier migration
   files applied; repair explicitly before retrying. Keep known-good image IDs
   and a database backup for the rollback plan; rebuilding can move local image
   tags even if cutover has not happened yet.

This shortens the disruptive phase; it is **not zero-downtime deployment**.
Incompatible migrations and replacement of singleton containers can still
interrupt requests. Ingress and PostgreSQL volumes remain untouched.
For optional manual CI publishing, GHCR pull-only deployments and spending
controls, see [Image releases](docs/IMAGE_RELEASES.md). Standalone Next.js output
and blue/green cutover are not implemented. The private monitoring-artifact
export stage remains available; source maps must not be served publicly.

## The four scenarios

### 1. Backend only (services + database)

Order matters: build first, migrate the DB, then replace long-running services.
On servers, use `bash scripts/deploy-stack.sh <environment> backend worker`;
the following individual commands illustrate the same sequence locally.

1. Write migrations as new `database/migrations/NNN_*.sql` files (append-only).
   Keep canonical SQL in `database/functions/**` in sync with the migrations.
   - *If the change is breaking for older app clients*, bump
     `app_private.app_version_policy.min_*_semver` in the same migration.
2. Build backend + worker while the old services continue running (worker runs
   baked `dist/` artifacts, so rebuild after TS worker changes):
   ```bash
   docker compose build backend worker
   ```
3. Run migrations, then replace services without rebuilding:
   ```bash
   docker compose run --rm migrate   # or DATABASE_URL=... ./database/migrate.sh
   docker compose up -d --no-build backend worker
   ```
4. Verify:
   - `GET /health` returns `200` and reports the expected `appVersionPolicy`.
   - Worker logs show tasks registered (`docker compose logs --tail=50 worker`).
   - `npm --workspace backend test`.

Constraints:

- Prod runs `POSTGRAPHILE_WATCH_PG: "false"`, so a restart is mandatory for any
  SQL/function change to be visible.
- Dropping/renaming a column mid-deploy breaks the currently-running app — gate
  it behind the version floor (see above).

### 2. Website only (frontend / Next.js)

Lowest-risk roll-out; no DB or API-contract change.

1. `npm --workspace frontend run typecheck` (runs GraphQL codegen against the
   checked-in schema snapshot) and `npm --workspace frontend run build`.
2. Build before swapping the container (build args are baked at image build time,
   so confirm environment values first). On a server use
   `bash scripts/deploy-stack.sh <environment> frontend`; locally:
   ```bash
   docker compose build frontend
   docker compose up -d --no-build frontend
   ```
3. Verify the deployed URL serves and the Caddy healthcheck passes.

If the frontend change depends on a new schema, deploy the backend first (or
behind the version floor).

### 3. Mobile app only

Slowest path due to App Store Connect / Play Console review.

1. Bump `APP_VERSION` and `APP_VERSION_CODE` in `mobile-app/app.config.ts`.
2. Build the store packages locally with the EAS `production` profile. The
   `--local` flag runs the native build on this machine instead of EAS hosted
   builders. Despite the profile name, it explicitly sets `TARGET_ENV=review`,
   so the immutable candidate embeds the stable review API host. From the
   repository root:
   ```bash
   cd mobile-app
   npx eas-cli build --local --profile production --platform android
   npx eas-cli build --local --profile production --platform ios
   ```
   Local EAS builds require a separate command per platform (`--platform all`
   is not supported).
   The CLI reports the local artifact paths: an Android App Bundle (`.aab`)
   and/or an iOS store package (`.ipa`). Local builds require the relevant
   platform toolchain (Android SDK/JDK for Android; macOS with Xcode for iOS)
   and store signing credentials. EAS-managed credentials may require EAS
   authentication; alternatively, configure local signing credentials. The
   Android build number and iOS build number come from `APP_VERSION_CODE`; keep
   them unique for each store upload.

   **Signing check before distribution:** `mobile-app/android/app/build.gradle`
   currently signs the Android `release` variant with the debug signing config.
   Do not upload that artifact to Play as a release; configure a dedicated
   release keystore/signing config first. iOS distribution also requires a
   valid Apple distribution certificate and provisioning profile. For local
   device/simulator development rather than store packages, use
   `npm run android:review` or `npm run ios:review` from `mobile-app`; these
   run/install a development build and do not replace the store artifacts.

   The EAS profile sets `TARGET_ENV=review` itself; do not override it to
   `prod` for a candidate. Fill in the Maps and Cloudinary fields in
   `mobile-app/config/environments/review.json` before building (see below).
3. Deploy/migrate the review stack and confirm it is healthy. Set
   `REVIEW_CANDIDATE_VERSION` to the exact `APP_VERSION` using
   `bash scripts/set-review-candidate-version.sh <version>`. Verify this version
   is newer than `PRODUCTION_APP_VERSION`, reaches review, and the released
   version still reaches production.
4. Submit that exact binary for review (both stores). Review latency ranges from
   hours (routine bugfix) to days (new app / major change).
5. After approval and production readiness checks, promote the exact binary by
   running `bash scripts/promote-review-candidate.sh`. It advances
   `PRODUCTION_APP_VERSION`, disables the candidate route, and sends the same
   embedded review hostname to production for that version.
6. Release, ideally with a staged/phased rollout, and monitor. Set the next
   candidate version only when ready to test it on the review stack.

The mobile binary is the one artifact you cannot change after shipping, so it is
the long pole in any combined upgrade.

### 4. Combined upgrade (all three)

Ordering resolves the chicken-and-egg between "new backend breaks old app" and
the immutable store candidate. **The migration 187 hard stop and two-phase plan
above override this generic sequence.** In particular, do not apply the current
unsplit 187 while preparing production for the candidate.

1. **Build version `n+1` with `TARGET_ENV=review`**; keep the currently released
   version `n` routed to production.
2. **Deploy the matching review backend + DB** (scenario 1), migrate the review
   database independently, then set `n+1` as the candidate and smoke-test it.
   Submit that exact binary to the stores only after this route is verified.
3. **Prepare production deployment artifacts** and verify compatibility. You
   may prebuild images and apply additive changes, but do not activate a
   breaking migration or raise the production version floor while the candidate
   is still awaiting approval unless intentionally forcing all older clients
   to update.
4. **Deploy the website** (scenario 2) if it depends on the new backend/schema,
   preserving compatibility with currently released clients until cutover.
5. Deploy only the compatible production backend + DB changes needed by the
   candidate; confirm both stores have approved it and verify production.
6. **Promote version `n+1`** with
   `bash scripts/promote-review-candidate.sh`. This records `n+1` as production
   and disables its review route; the embedded review hostname now routes it to
   production. Version `n` stayed on production throughout.
7. **Release the approved binaries** on both stores and verify availability and
   production behavior. A staged rollout does not itself protect old clients.
   Once the breaking-change prerequisites are met, deploy the breaking migration
   and corresponding platform floors together; account for cache and gate
   limitations. After release, set `n+2` as the next review candidate when ready.
   Any rollback must restore a known-good **production** backend compatible with
   the current DB; never send released users to the isolated review database.

Decide up front: **backward-compatible** (ship backend/web independently, let
mobile users update lazily) vs **breaking** (the sequence above is mandatory and
the floor is the failsafe).

## Mobile review and backend cutover

### Build-time public configuration

`TARGET_ENV` selects `mobile-app/config/environments/<TARGET_ENV>.json` for
both local and hosted builds. This JSON is the source of truth for API URLs,
diagnostics, Google Maps keys, and Cloudinary uploads; no local `.env` or EAS
environment variables are needed for these integrations. Legacy
`EXPO_*GOOGLE_MAPS_API_KEY` and `EXPO_PUBLIC_CLOUDINARY_*` variables no longer
override the JSON configuration.

Each environment file contains these public integration fields:

```json
{
   "googleMaps": {
      "androidApiKey": "",
      "iosApiKey": ""
   },
   "cloudinary": {
      "cloud": "",
      "uploadPreset": ""
   }
}
```

Replace empty strings with the actual public values before using maps/uploads.
Empty strings leave an integration unconfigured; image uploads fail with an
explicit configuration error. Missing or non-string fields fail config
validation. Maps keys are injected into native platform configuration, not
duplicated in `extra.appSettings`. Cloudinary settings are bundled in
`extra.appSettings` for runtime uploads. Restrict Google keys by application
(Android package and signing certificate, iOS bundle identifier) and API. Use a
restricted **unsigned** Cloudinary upload preset; never commit or bundle a
Cloudinary API secret or other server credentials.

The EAS `production` profile selects `TARGET_ENV=review`. Its JSON values stay
embedded after promotion: routing changes the backend, not Maps keys,
Cloudinary destinations, or diagnostics. Configure review's public integrations
to remain suitable for the released production app; promotion does not load
`prod.json`. Review uploads to a separate Cloudinary cloud would continue there
after promotion.

Preview the selected configuration from `mobile-app` before packaging:

```bash
TARGET_ENV=review npx expo config --type public
```

Verify native Maps keys, `extra.appSettings.cloudinary`, URLs, diagnostics, and
version/build numbers, then smoke-test maps and image uploads in the signed
release build. Native key changes require rebuilding native projects/binaries;
when using existing local generated projects, regenerate/sync them with Expo
prebuild before compiling. The ignored `.env` may still configure optional
tooling (for example schema generation), but does not select runtime settings.

### Version-aware routing and promotion

The app keeps a stable API hostname per build, while routing selection is
version-aware. `TARGET_ENV=prod` uses `www.tope-la.com`; `TARGET_ENV=review` uses
`review.tope-la.com`. On the review host, the ingress matches the exact
`x-app-version` header for GraphQL/health and `appVersion` query parameter for
OAuth starts. The matching candidate reaches review; all other *versioned mobile
requests* reach production. Health requests carry both version and platform
headers. Versionless review-website GraphQL/auth requests and OAuth callbacks
already in flight stay on review. New mobile OAuth starts carry a version and
are routed by it.

Release state in `.env.ingress` records both `PRODUCTION_APP_VERSION` (`n`) and
`REVIEW_CANDIDATE_VERSION` (`n+1`). The candidate must exactly match
`APP_VERSION` in `mobile-app/app.config.ts` and be newer than production. Manage
the candidate with `bash scripts/set-review-candidate-version.sh <version|none>`;
use `none` only to cancel a candidate, not to promote it:

1. Deploy the isolated review stack, then set `n+1` before submitting its
   `TARGET_ENV=review` binary. Version `n` continues to use production while
   `n+1` and its health/version floor use the review stack.
2. After approval and production readiness checks, run
   `bash scripts/promote-review-candidate.sh`. No app rebuild is needed: the
   script atomically sets production to `n+1` and disables candidate routing,
   so `n+1` now routes to production.
3. When preparing the next release, set `n+2`; only that exact version returns
   to review. The candidate setting is singular, so only one version is tested
   on review at a time.

Versioned mobile requests with a version other than the configured candidate
default to production. On the review hostname, requests without version
metadata stay on review to support the review website and OAuth callback flows;
the production hostname always routes API paths to production. This routing
setting is not an authorization boundary: keep review credentials and data
isolated, and retain each stack's independent minimum-version floor. Never use a
version route rollback to send an already-released version to review. For
post-release rollback, restore a known-good production backend/image and leave
version routing pointed at production.

Review and production databases are intentionally separate. Review accounts,
sessions, and test data do not move to production. A session/token created on the
review stack may be invalid after cutover; test with a fresh production sign-in
and ensure the app clears or recovers from stale review credentials and cached
account data. Do not copy reviewer/test data into production as part of the
switch.

The repository provides a shared production/review Caddy ingress in
`docker-compose.ingress.yml`. Production and review services share its external
`mutuity-edge` network. The dedicated test host uses a separate ingress Compose
file, Caddyfile, environment file, and `mutuity-test-edge` network. Do not put
the test hostname in the production/review Caddyfile.

The candidate config is embedded in the immutable binary, but promotion does not
change its hostname. Instead, exact version routing maps the same review origin
to review before approval and production after promotion. A separately built
`TARGET_ENV=prod` binary is not the same artifact approved from the review
submission.

## Remote deployment procedures

Use `docker-compose.prod.yml` for the application services on all hosts, but
use distinct Compose projects, environment files, named volumes, and Docker
networks for each environment. Copy each `.example` file to the named live env
file on the corresponding server; do not commit live env files or reuse secrets
between environments. The examples contain placeholders that must be replaced.

### A. Dedicated test host

This host has one test application stack and its own Caddy ingress. It must not
use the production/review ingress Caddyfile or its Caddy volumes.

1. On the test server, copy `.env.test.example` to `.env.test` and
   `.env.test-ingress.example` to `.env.test-ingress`. Set test-only database,
   session, and OAuth credentials; set the actual test domain and mail policy.
   The test app stack uses `EDGE_NETWORK_NAME=mutuity-test-edge` and the aliases
   `backend-test` / `frontend-test`.
2. Point `test.tope-la.com` DNS to this host. Allow inbound TCP 80/443 (and UDP
   443 if using HTTP/3). Ensure those ports are not held by a previous Caddy.
3. Create this host's private Docker network and persistent Caddy volumes once:
   ```bash
   docker network create mutuity-test-edge
   docker volume create mutuity-test_caddy_data
   docker volume create mutuity-test_caddy_config
   ```
   If they already exist, keep and reuse them. Never use `docker compose down -v`
   or prune volumes when you need to preserve the test database or Caddy state.
4. Build images first, then start PostgreSQL, apply migrations and replace/start
   the app services (existing services remain running during the build):
   ```bash
   bash scripts/deploy-stack.sh test
   ```
5. Start the test-only ingress:
   ```bash
   docker compose -p mutuity-test-ingress -f docker-compose.test-ingress.yml --env-file .env.test-ingress up -d
   ```
6. Verify `https://test.tope-la.com/health`, GraphQL, WebSocket subscriptions,
   OAuth callbacks (if configured), frontend health, and worker logs. For future
   test deployments, use the script with only the affected services: build first,
   then migrate and replace. The Test application is one isolated app
   stack; it has no review candidate routing.
7. To run GlitchTip on this same Test VPS, follow [the monitoring guide](docs/MONITORING.md).
   It attaches to `mutuity-test-edge` without publishing ports; Test Caddy remains
   the only ingress. Point `errors.test.tope-la.com` DNS at this Test VPS, set
   `MONITORING_HOST` and `TEST_GLITCHTIP_UPSTREAM` in `.env.test-ingress`, and
   restart the test ingress Caddy after changing its mounted Caddyfile. Then
   start the separate `mutuity-monitoring` Compose project using `.env.monitoring`.
   Optional Test application DSNs are configured in `.env.test` and use
   `SENTRY_ENVIRONMENT=test`.

### B. Production/review host: initial setup and production

This host has one shared production/review ingress and an always-on production
application stack. The review application stack is optional and can be stopped
between candidate cycles. The production/review Caddy config must not contain
`test.tope-la.com`.

1. On this host, copy `.env.prod.example` to `.env.prod`,
   `.env.review.example` to `.env.review`, and `.env.ingress.example` to
   `.env.ingress`. Replace all example domains and secrets. Set the production
   app URLs to the actual domains. In `.env.ingress`, set `PRODUCTION_HOSTS` to
   a whitespace-separated list of unique production web/API/mobile hostnames;
   list a hostname only once even when web and API share it, and do not include
   `review.tope-la.com` or `test.tope-la.com` because they have separate site
   definitions. Keep
   `PRODUCTION_APP_VERSION` equal to the currently released mobile version and
   `REVIEW_CANDIDATE_VERSION=__NO_REVIEW_CANDIDATE__` initially. Point DNS for
   production domains and `review.tope-la.com` to this host.
   Production supports the same web API URL scheme as test: set
   `NEXT_PUBLIC_GRAPHQL_URL=https://<production-host>/api/graphql`,
   `NEXT_PUBLIC_GRAPHQL_WS_URL=wss://<production-host>/api/graphql`, and
   `NEXT_PUBLIC_BACKEND_URL=https://<production-host>/api`. Caddy strips `/api`
   before proxying to the backend; the unprefixed `/graphql`, `/health`, and
   `/auth/*` routes remain available for mobile clients. Use the exact same
   hostname in these URLs, DNS, and `PRODUCTION_HOSTS` (for example,
   `next.tope-la.com` is different from `next.topela.com`). Public frontend
   variables are baked into the browser bundle: rebuild the frontend after
   changing them, rather than only restarting it.
2. Ensure TCP 80/443 (and UDP 443 if using HTTP/3) reach the ingress. Create the
   shared network and the ingress's persistent Caddy volumes once:
   ```bash
   docker network create mutuity-edge
   docker volume create mutuity-prod_caddy_data
   docker volume create mutuity-prod_caddy_config
   ```
   Reuse them on later deploys; do not remove the volumes. If migrating an
   existing deployment, stop its old per-stack Caddy before starting the shared
   ingress, and preserve any existing certificate volumes instead of creating
   new ones.
3. Build images, then bring up/migrate the production database and start/replace
   production services:
   ```bash
   bash scripts/deploy-stack.sh prod
   ```
4. Start the shared production/review ingress:
   ```bash
   docker compose -p mutuity-ingress -f docker-compose.ingress.yml --env-file .env.ingress up -d
   ```
5. Verify production web/mobile hosts, `/health`, GraphQL and WebSocket, CORS,
   OAuth callbacks, and worker logs. The app stack publishes PostgreSQL only on
   loopback (default `5532`); backend/frontend are exposed only on the Docker
   network. Change `POSTGRES_HOST_PORT` if that host-local port is occupied.

### C. Production/review host: candidate review and promotion

Only start review when there is a candidate to exercise. Its DB volume and
network namespace are separate from production; its fixed edge aliases make it
reachable to Caddy when it is running. Review uses PostgreSQL host port `5533`
by default and mail delivery is disabled by default.

1. Bump `APP_VERSION` / `APP_VERSION_CODE`, build the mobile candidate with
   `TARGET_ENV=review`, and submit that immutable binary only after review-stack
   smoke tests pass.
2. Build first, then start/migrate review and deploy its backend/worker/frontend:
   ```bash
   bash scripts/deploy-stack.sh review
   ```
3. Set the candidate route. The script requires its version to equal
   `APP_VERSION` and be newer than `PRODUCTION_APP_VERSION`; it validates Caddy
   before recreating ingress. It reuses the running ingress's Compose project
   for this checkout, even if it was started with a different project name.
   If another container publishes port 80 or 443, it exits without changing
   the environment file; confirm whether this is the old per-stack Caddy and
   stop only that container before retrying (never stop unrelated services):
   ```bash
   bash scripts/set-review-candidate-version.sh <APP_VERSION>
   ```
   Confirm the released version routes to production and the candidate version
   routes to review for health, GraphQL, subscriptions, and OAuth.
4. After store approval, deploy and verify only production changes compatible
   with the released clients. For migration 187, the hard stop and proposed
   split above apply; the current file cannot serve as this additive phase.
5. Promote the exact candidate binary without rebuilding it:
   ```bash
   bash scripts/promote-review-candidate.sh
   ```
   This updates `PRODUCTION_APP_VERSION` and disables the candidate route as
   one validated ingress update. Verify candidate health, GraphQL, WebSocket,
   OAuth, and fresh production sign-in, then release on both stores. Once the
   new binaries are obtainable and other prerequisites are satisfied, apply a
   breaking migration and the matching platform floors together. A phased rollout
   and store approval alone are not sufficient.
6. Once no candidate requests need review, stop only its app services while
   retaining its named database volume for the next cycle:
   ```bash
   docker compose -p mutuity-review -f docker-compose.prod.yml --env-file .env.review stop backend worker frontend postgres
   ```
   Do not use `down -v`. The shared ingress and production stack remain online.
   Before the next candidate, start/migrate review, deploy the services, then
   set the next candidate version. Never route an already-released version to
   the review stack; post-release rollback restores a known-good production
   backend/image.

### D. Routine updates and shutdown

- For every app stack update: use `bash scripts/deploy-stack.sh <environment>`
   (optionally selecting services) to build before migrations and cutover.
  Keep production up; review and test may be stopped when idle.
- Restart the appropriate ingress after changing its Caddyfile or ingress env.
  The production/review server uses `docker-compose.ingress.yml` plus
  `.env.ingress`; the dedicated test server uses
  `docker-compose.test-ingress.yml` plus `.env.test-ingress`.
- OAuth routing on shared web/API hosts distinguishes the provider callback
   from its processed result: `/auth/google/callback?code=...&state=...` and
   Apple's callback POST go to the backend; GET `/auth/{google,apple}/callback`
   with `status=...` goes to the frontend. Keep the result-page match before
   all `/auth/*` API matches, including review version routing. Otherwise even
   a successful sign-in is reprocessed as a callback missing `code`/`state`,
   and the resulting error URL redirects to itself. After ingress updates,
   verify the Google `status=error` result URL returns HTTP 200 with recovery
   actions, not HTTP 302 to itself. Run `npm run test:oauth-ingress` locally
   for isolated Caddy routing regressions (requires Docker; no app/DB needed).
- To stop an environment without deleting data, use `docker compose ... stop` or
  `down` without `-v`. Named Postgres and Caddy volumes are persistent state;
  back them up before host migration or destructive cleanup.

## Pre-release checklist

### Realtime balance and inbox rollout (migration 161)

- Deploy `database/migrations/161_notification_realtime_foundation.sql` before
  either updated client. Restart PostGraphile when schema watching is disabled:
  all three notification ordering enums must expose `CREATED_AT_DESC` and `ID_DESC`.
- This migration is additive/backward-compatible; older mobile binaries continue
  working and no minimum-version floor increase is required for this change alone.
- The clients share one account subscription, reconcile after reconnect/foreground,
  and retain loaded balance/history/inbox windows during refresh. Notification
  pagination expands the chronological window in **every** source, rather than
  paginating only generic account notifications.
- On the review stack, check with two accounts/devices: incoming gifts/refunds/rewards
  update the open contribution balance and history; all three inbox event sources
  increase the unread badge; single/all-read actions clear it across devices.
- Repeat after background/offline recovery and logout/login as another account.
  Old-account counts, balances and rows must never remain visible.
- Narrow-screen web navigation shows unread badges inside the navigation drawer;
  the native app shows its badge on the Notifications bottom tab.

### General checks

- [ ] All migrations written and locally verified (`./database/migrate.sh`).
- [ ] `app_private.app_version_policy` floor bumped **iff** this release breaks
      older clients.
- [ ] Backend `npm --workspace backend test` green; `/health` reports the correct
      `appVersionPolicy`.
- [ ] Worker rebuilt with the backend (`--build`).
- [ ] Frontend `typecheck` + `build` green.
- [ ] Mobile `APP_VERSION` / `APP_VERSION_CODE` bumped; binary built with the
      correct `TARGET_ENV`.
- [ ] `PRODUCTION_APP_VERSION` matches the released version and
      `REVIEW_CANDIDATE_VERSION` matches a newer candidate `APP_VERSION`.
- [ ] Verify current production version routes to production and candidate
      version routes to review for health, GraphQL, subscriptions, and OAuth.
- [ ] After approval, promotion advanced production version and disabled
      candidate routing; verify production without rebuilding the binary.
- [ ] Production cutover tested with fresh sign-in; review sessions and data
      are treated as isolated and are not assumed to transfer.
- [ ] Rollback path agreed (previous image tag / previous migration set
      documented).