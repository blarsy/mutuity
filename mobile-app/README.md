# Mobile app

## iOS build configurations

`TARGET_ENV` selects backend/app settings; it does not select the native build
configuration. The npm scripts explicitly select both:

| npm script | Environment | Xcode configuration |
| --- | --- | --- |
| `ios` | local | Debug |
| `ios:test` | test | Debug |
| `ios:review` | review | Release |
| `ios:prod` | prod | Release |
| `storybook:ios` | local | Debug |

Run these scripts from the mobile app directory. Debug supports Metro and the
development client. Release bundles JavaScript and disables development tooling
(`__DEV__` is false). `start:review` and `start:prod` only start Metro; they do not
create a Release binary.

React Native's CocoaPods build phase switches its prebuilt framework to match the
Xcode configuration automatically. Do not run Debug and Release builds against
the same Pods directory concurrently. If an unmarked stale framework breaks a
Debug build, use the recovery below.

## iOS development build troubleshooting

If an x86_64 simulator Debug build fails to link `RCTPackagerConnection` from
`expo-dev-launcher`, check whether the installed React Native prebuilt framework
is the Release variant. React Native's artifact switcher assumes an unmarked
framework is Debug; a stale Release framework with no configuration marker can
therefore cause this error. The iOS deployment-target warnings for the Maps and
Sentry privacy bundles are separate warnings, not the cause of the link failure.

To restore the cached Debug framework without deleting the native project or
clearing all Xcode caches, run the following from the mobile app directory while
no other iOS build is running:

```sh
cd ios/Pods
RN_VERSION=$(node -p "require('../../node_modules/react-native/package.json').version")
tar -tzf "ReactNativeCore-artifacts/reactnative-core-$RN_VERSION-release.tar.gz" >/dev/null && \
   tar -tzf "ReactNativeCore-artifacts/reactnative-core-$RN_VERSION-debug.tar.gz" >/dev/null && \
   node ../../node_modules/react-native/scripts/replace-rncore-version.js -c Release -r "$RN_VERSION" -p "$PWD" && \
   node ../../node_modules/react-native/scripts/replace-rncore-version.js -c Debug -r "$RN_VERSION" -p "$PWD" && \
   cd ../.. && npm run ios
```

This uses the Debug and Release tarballs already downloaded by CocoaPods. If they
are missing or damaged, reinstall the pods first. Do not use Expo prebuild
`--clean` on a native project containing uncommitted customizations.

## Mobile monitoring (GlitchTip)

Monitoring is opt-in. Set `EXPO_PUBLIC_GLITCHTIP_DSN` to the **public project DSN**
when building a native release with `TARGET_ENV=test`, `review` or `prod`. An empty
DSN, local environment, `__DEV__`, Jest, Storybook (env or bundled config), or
Expo Go disables initialization and root wrapping. No transport is created in
those modes. Runtime settings are read from Expo `extra.monitoring`; only the DSN
and Storybook boolean are exposed, never upload credentials.

Unhandled JS exceptions/rejections and native crashes are enabled. Explicit
`logAppEvent` errors are captured once per Error object; info/debug/warn stay
console-only. Console logs are not converted to telemetry. Root React Navigation
transactions are sampled at **1%**; only the five static tab names and timing are
retained. In-screen imperative flows are not separately instrumented. There are
no sessions, replay, profiles, screenshots, view hierarchy, log ingestion,
automatic HTTP tracing, or outbound trace headers.

## Privacy boundary

JS events use a fail-closed allowlist. Request headers, query strings, bodies,
users, breadcrumbs, arbitrary contexts/tags/extra, GraphQL variables, chat content,
error messages, stack source/locals, transaction spans, and attachments are
dropped. Error types, static logger codes, sanitized stack coordinates, build
metadata and debug IDs remain. Do not add account IDs, tokens, variables or chat
text to Sentry scope APIs. Native Release integration provides actual package,
version and build metadata; manifest version/build is a fallback. Environment is
`TARGET_ENV`, separate from release identity.

**Native caveat:** JS `beforeSend` does not process native crash reports. Native
defaults have PII, sessions, screenshots, view hierarchy, threads, breadcrumbs and
request capture disabled through SDK options, but native crash metadata (device/OS,
crash reason, native frames) still comes from the native SDK. Do not put sensitive
values in native exception messages. Validate native envelopes and configure
GlitchTip server-side scrubbing/retention before enabling production. A stricter
native allowlist would require separately reviewed native SDK callbacks; this
change does not claim JS sanitization applies to native crashes.

## Existing native projects: required follow-up

This Expo 54 app ignores its generated native projects in Git. Adding the dependency and Expo
plugin **does not modify those existing projects or install pods**. No large native
project files were hand-edited for this integration. Before enabling monitoring:

1. In a clean, disposable branch/worktree, configure the public DSN, `TARGET_ENV`
   and build-only `SENTRY_ORG`/`SENTRY_PROJECT`, then run Expo prebuild (without
   `--clean` initially). Review the generated iOS/Android changes, especially
   autolinking, Sentry build phases/Gradle hooks and existing Maps/permissions.
   Never run destructive prebuild against uncommitted native customizations.
2. Install iOS pods and rebuild native binaries, or use the existing EAS build
   profiles after reviewing the generated changes. An OTA/Metro refresh alone is
   insufficient. Expo Go cannot validate native crashes. Keep manifest and native
   version/build numbers synchronized.
3. Use a disposable release build with synthetic, non-personal errors to validate
   JS rejection, logger and native crash reporting, privacy and symbolication.
   A native crash is delivered on the following launch. Do not test against live
   users. Nothing in this change deploys or sends a test event.

## Source maps / native symbols

Metro uses the installed Sentry Expo configuration for debug IDs and preserves
the existing Expo SVG transformer and outer Storybook wrapper. The serializer
also requires app-resolvable `metro`; the matching Expo
54 Metro 0.83.3 version is declared directly in dev dependencies, rather than
relying on a transitive dependency nested inside Expo. When a DSN is
present the Expo Sentry plugin targets the DSN's **origin**, not sentry.io.
Reverse-proxy subpath hosting needs an explicitly reviewed plugin URL adjustment.

Upload configuration is **build-only**: `SENTRY_ORG`, `SENTRY_PROJECT` and a secret
`SENTRY_AUTH_TOKEN` in the build runner. Never prefix the token with `EXPO_PUBLIC_`,
put it in Expo config, commit it, or ship it in the app. The example environment
disables automatic uploads (`SENTRY_DISABLE_AUTO_UPLOAD=true`) for safe local
builds. To enable uploads, remove/set that flag false only in the reviewed build
pipeline; ensure its CLI server URL points at GlitchTip as well.

When archiving directly in Xcode, the app's `.env` is not necessarily loaded into
the native build scripts. For an unauthenticated local archive, set
`SENTRY_DISABLE_AUTO_UPLOAD=true` in the ignored `ios/.xcode.env.local` file.
This skips both source-map and dSYM uploads, but does not disable crash reporting.
Remove that local override when using a securely configured upload environment;
do not place the upload token in a committed file or expose it to the app.

GlitchTip's Sentry API compatibility does not guarantee every current sentry-cli
artifact/debug-ID/native-symbol endpoint is supported by the deployed version.
Verify JS/Hermes source maps and iOS dSYMs/Android native symbols on that instance;
retain matching maps and symbols for **each** release/build. Uploading them to
sentry.io will not help GlitchTip. If debug-ID uploads are unsupported, use the
instance-supported legacy release/dist artifact workflow with matching bundle
names/URL prefixes and verify the sanitized bundle filenames resolve correctly.
Without supported uploads, events still work but stacks may remain minified or
unsymbolicated. Expo export/OTA bundles need their own matching upload workflow;
the native plugin alone does not configure OTA artifact publishing.