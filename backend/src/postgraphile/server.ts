import "../monitoring/instrument.js";
import { flushMonitoring } from "../monitoring/instrument.js";
import { reportExpressError, reportGraphqlError } from "../monitoring/errors.js";
import { createDatabasePing, createReadinessHandler } from "./readiness.js";

import { createServer } from "node:http";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { GraphQLError } from "graphql";
import { Pool } from "pg";
import { postgraphile, makePluginHook, enhanceHttpServerWithSubscriptions } from "postgraphile";
import PgPubSub from "@graphile/pg-pubsub";
import { IncomingMessage } from "http";

import { handleAppleCallback } from "../auth/appleCallback.js";
import { handleGoogleCallback } from "../auth/googleCallback.js";
import {
  buildMobileSocialCallbackUrl,
  normalizeMobileSocialCallbackNextDestination,
  normalizeSocialAuthCallbackContext,
  resolveDefaultFrontendBaseUrl,
  resolveDefaultMobileAppBaseUrl,
  resolveLocalUrl,
  type SocialAuthCallbackContext
} from "../auth/socialCallback.js";
import { translate } from "../i18n/index.js";
import { getLanguage } from "../i18n/getLanguage.js";
import {
  generateSocialAuthNonce,
  signPendingLinkToken,
  signPendingRegistrationToken,
  signSocialAuthState,
  verifyPendingLinkToken,
  verifyPendingRegistrationToken
} from "../auth/socialState.js";
import { createAuthSessionMiddleware, createSessionForAccount, getSessionCookieOptions, SESSION_COOKIE_NAME } from "../auth/session.js";
import { logWebApiError, logWebApiInfo } from "../logging/operationalLogger.js";
import { createAuthGraphqlPlugin } from "./authGraphqlPlugin.js";
import { createGraphqlBodyParser } from "./graphqlBodyParser.js";
import { createGraphqlVersionGate } from "./graphqlVersionGate.js";
import { createLegacyAppUpdateRouter } from "./legacyAppUpdate.js";
import { getAppVersionFloor } from "./version.js";

const app = express();
// PgPubSub is published as CJS and can appear as default.default under ESM interop.
const PgPubSubPlugin =
  ((PgPubSub as unknown as { default?: { default?: unknown } }).default?.default as object | undefined) ??
  ((PgPubSub as unknown as { default?: unknown }).default as object | undefined) ??
  (PgPubSub as unknown as object);
const pluginHook = makePluginHook([PgPubSubPlugin]);
const ALLOWED_PG_ROLES = new Set(["anonymous", "identified_account", "admin"]);
const SAFE_GRAPHQL_ERROR_CODES = new Map<string, string>([]);
for (const message of [
  "Campaign is not currently linkable",
  "Listing is accepted until the campaign ends",
  "Pending application cannot be replaced for 24 hours",
  "This application is no longer available for review",
  "Rejection note must not exceed 2000 characters"
]) SAFE_GRAPHQL_ERROR_CODES.set(message, "BAD_USER_INPUT");
for (const message of [
  "Only the campaign creator can triage joined listings",
  "Only the resource creator can join a campaign",
  "Only the need creator can join a campaign"
]) SAFE_GRAPHQL_ERROR_CODES.set(message, "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign start_at must be before end_at", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign airdrop_at must be between start_at and end_at", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Topes amount must be greater than zero", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Topes for leg_up must be between 10 and 99", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Topes for sharing must be between 100 and 999", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Topes for commitment must be between 1000 and 4999", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Topes for rare_contribution must be at least 5000", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource title is required", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource location is required", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource description must be 8000 characters or fewer", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource expiration must be in the future", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource must be marked as a product, a service, or both", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("One or more resource categories are invalid", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Resource is no longer active", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource has expired", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource creators cannot bid on their own resources", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Resource bid not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Resource bid is no longer open", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource bid response must be accepted or declined", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only the resource creator can respond to bids", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("required_people_count must be at least 2 when multiple_people_required is true", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("required_people_count must be positive", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Need not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Need is no longer active", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Need claim not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Need claim is no longer open", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Need claim is closed", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only the claimer can cancel this claim", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only the need creator can decline this claim", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Claim conversation not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Message body is required", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only administrators can add moderation notes", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only managers can add moderation notes", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Moderation notes are not allowed for approved campaigns", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only need creator can settle claims", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only claim participants can send messages", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only claim participants can read messages", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only resource conversation participants can send messages", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only resource conversation participants can read messages", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only conversation participants can update typing state", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Conversation can only be started by the need creator", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Need creator cannot message themselves", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Resource owner cannot message themselves", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Moderation notes are allowed only for pending campaigns", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Moderation note body is required", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only administrators can approve campaigns", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only managers can approve campaigns", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign can only be approved from pending or awaiting adaptation status", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign can only be approved from pending status", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only the campaign creator can edit this campaign", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign can only be edited while pending or awaiting adaptation", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Only the campaign creator or administrator can view moderation events", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign is not eligible for need linking", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign need relation not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Only the campaign creator can triage joined needs", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign need can only be triaged from pending status", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign resource relation not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Only the campaign creator can triage joined resources", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Campaign resource can only be triaged from pending status", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Recipient account not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Gift amount must be greater than zero", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("You cannot gift tokens to your own account", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Password reset is required before sign in.", "PASSWORD_RESET_REQUIRED");
SAFE_GRAPHQL_ERROR_CODES.set("Only administrators can create or modify grants", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only administrators can modify grant targets", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Only administrators can access admin support data", "FORBIDDEN");
SAFE_GRAPHQL_ERROR_CODES.set("Administrator account context is required", "UNAUTHENTICATED");
SAFE_GRAPHQL_ERROR_CODES.set("Grant title is required", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Grant awarded token amount must be a positive integer", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Grant max successful claim count must be positive", "BAD_USER_INPUT");
SAFE_GRAPHQL_ERROR_CODES.set("Grant not found", "NOT_FOUND");
SAFE_GRAPHQL_ERROR_CODES.set("Recent re-authentication is required to link social identities", "UNAUTHENTICATED");
/**
 * Error codes set by our own code (auth plugin etc.) whose messages are
 * already user‑safe and translated.  These always pass through as‑is.
 */
const PRESERVE_ERROR_CODES = new Set([
  "PASSWORD_RESET_REQUIRED",
  "RATE_LIMITED",
  "GRAPHQL_AUTH_ERROR",
  "APP_UPDATE_REQUIRED",
]);
const SAFE_GRAPHQL_ERROR_PATTERNS: Array<{
  pattern: RegExp;
  message: string;
  code: string;
}> = [
  {
    pattern: /resource has expired/i,
    message: "Resource has expired",
    code: "BAD_USER_INPUT"
  },
  {
    pattern: /resource is no longer active/i,
    message: "Resource is no longer active",
    code: "BAD_USER_INPUT"
  },
  {
    pattern: /resource creators cannot bid on their own resources/i,
    message: "Resource creators cannot bid on their own resources",
    code: "FORBIDDEN"
  },
  {
    pattern: /resource bid not found/i,
    message: "Resource bid not found",
    code: "NOT_FOUND"
  },
  {
    pattern: /resource bid is no longer open/i,
    message: "Resource bid is no longer open",
    code: "BAD_USER_INPUT"
  },
  {
    pattern: /resource bid response must be accepted or declined/i,
    message: "Resource bid response must be accepted or declined",
    code: "BAD_USER_INPUT"
  },
  {
    pattern: /only the resource creator can respond to bids/i,
    message: "Only the resource creator can respond to bids",
    code: "FORBIDDEN"
  },
  {
    pattern: /campaign need relation not found/i,
    message: "Campaign need relation not found",
    code: "NOT_FOUND"
  },
  {
    pattern: /only the campaign creator can triage joined needs/i,
    message: "Only the campaign creator can triage joined needs",
    code: "FORBIDDEN"
  },
  {
    pattern: /campaign need can only be triaged from pending status/i,
    message: "Campaign need can only be triaged from pending status",
    code: "BAD_USER_INPUT"
  },
  {
    pattern: /campaign resource relation not found/i,
    message: "Campaign resource relation not found",
    code: "NOT_FOUND"
  },
  {
    pattern: /only the campaign creator can triage joined resources/i,
    message: "Only the campaign creator can triage joined resources",
    code: "FORBIDDEN"
  },
  {
    pattern: /campaign resource can only be triaged from pending status/i,
    message: "Campaign resource can only be triaged from pending status",
    code: "BAD_USER_INPUT"
  },
  {
    pattern: /only managers can/i,
    message: "Only administrators can perform this action",
    code: "FORBIDDEN"
  }
];
const AUTHENTICATION_ERROR_PATTERNS = [
  /authentication required/i,
  /permission denied for schema app_private/i,
  /permission denied for function app_private\./i
];

const DATABASE_URL = process.env.DATABASE_URL;
const port = Number(process.env.BACKEND_PORT ?? 5050);
const isProduction = process.env.NODE_ENV === "production";
const allowGraphiql = process.env.ALLOW_GRAPHIQL
  ? process.env.ALLOW_GRAPHIQL === "true"
  : !isProduction;
const watchPg = process.env.POSTGRAPHILE_WATCH_PG
  ? process.env.POSTGRAPHILE_WATCH_PG === "true"
  : !isProduction;
const allowDevAuthHeaders = process.env.ALLOW_DEV_AUTH_HEADERS !== "false";
const sessionSecret = process.env.SESSION_SECRET ?? "dev-only-change-me";
const corsAllowlist = (process.env.BACKEND_CORS_ORIGINS ?? "http://localhost:3000")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
const frontendBaseUrl = resolveDefaultFrontendBaseUrl(process.env);
const mobileAppBaseUrl = resolveDefaultMobileAppBaseUrl(process.env);
const GOOGLE_OAUTH_CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || "";
const GOOGLE_OAUTH_CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || "";
const GOOGLE_OAUTH_CALLBACK_URL = resolveLocalUrl(
  process.env.GOOGLE_OAUTH_CALLBACK_URL?.trim(),
  "http://localhost:5050/auth/google/callback",
  process.env
);
const GOOGLE_OAUTH_SCOPES = process.env.GOOGLE_OAUTH_SCOPES?.trim() || "openid email profile";
const SOCIAL_AUTH_STATE_SECRET = process.env.SOCIAL_AUTH_STATE_SECRET?.trim() || "";
const APPLE_OAUTH_CLIENT_ID = process.env.APPLE_OAUTH_CLIENT_ID?.trim() || "";
const APPLE_OAUTH_TEAM_ID = process.env.APPLE_OAUTH_TEAM_ID?.trim() || "";
const APPLE_OAUTH_KEY_ID = process.env.APPLE_OAUTH_KEY_ID?.trim() || "";
const APPLE_OAUTH_PRIVATE_KEY = process.env.APPLE_OAUTH_PRIVATE_KEY?.trim() || "";
const APPLE_OAUTH_CALLBACK_URL = resolveLocalUrl(
  process.env.APPLE_OAUTH_CALLBACK_URL?.trim(),
  "http://localhost:5050/auth/apple/callback",
  process.env
);
const GOOGLE_OAUTH_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const APPLE_OAUTH_AUTHORIZE_URL = "https://appleid.apple.com/auth/authorize";
const CONFIRM_SOCIAL_LINK_SQL =
  "select app_private.confirm_social_identity_link($1, $2, $3, $4, $5, $6)";
const RESOLVE_EXTERNAL_IDENTITY_SQL =
  "select * from app_private.resolve_account_for_external_identity($1, $2, $3, $4);";
const REGISTER_LOCAL_ACCOUNT_WITH_SOCIAL_IDENTITY_SQL =
  "select app_public.register_local_account_with_social_identity($1, $2, $3, $4, $5, $6, $7, $8, $9)";
const APPLE_OAUTH_CALLBACK_ROUTE = "/auth/apple/callback";
if (!DATABASE_URL) {
  throw new Error("Missing DATABASE_URL.");
}

if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
  throw new Error("Missing SESSION_SECRET in production.");
}

const pool = new Pool({
  connectionString: DATABASE_URL
});

type GraphqlRequestDiagnostic = {
  method: string;
  path: string;
  contentType: string | undefined;
  contentLength: string | undefined;
  readableAtMiddlewareEntry: boolean;
  readableEndedAtMiddlewareEntry: boolean;
  completeAtMiddlewareEntry: boolean;
  destroyedAtMiddlewareEntry: boolean;
};

const graphqlRequestDiagnostics = new WeakMap<IncomingMessage, GraphqlRequestDiagnostic>();

function toLoggedError(error: GraphQLError) {
  const originalError =
    error.originalError instanceof Error
      ? {
          name: error.originalError.name,
          message: error.originalError.message,
          stack: error.originalError.stack
        }
      : error.originalError;

  return {
    message: error.message,
    path: error.path,
    extensions: error.extensions,
    originalError
  };
}

function sanitizeGraphQLError(error: GraphQLError, req: IncomingMessage) {
  const language = getLanguage(req);
  const message = error.message;
  const code = error.extensions?.code as string | undefined;

  // Errors thrown by our own code with a known safe code are already
  // translated and safe to return as‑is.
  if (code && PRESERVE_ERROR_CODES.has(code)) {
    return error;
  }

  if (AUTHENTICATION_ERROR_PATTERNS.some(pattern => pattern.test(message))) {
    return new GraphQLError(
      translate("auth.authentication_required", language),
      error.nodes,
      error.source,
      error.positions,
      error.path,
      error.originalError,
      { code: "UNAUTHENTICATED" }
    );
  }

  const safeCode = SAFE_GRAPHQL_ERROR_CODES.get(message);

  if (safeCode) {
    return new GraphQLError(
      message,
      error.nodes,
      error.source,
      error.positions,
      error.path,
      error.originalError,
      { code: safeCode }
    );
  }

  const safePatternMatch = SAFE_GRAPHQL_ERROR_PATTERNS.find(entry => entry.pattern.test(message));

  if (safePatternMatch) {
    return new GraphQLError(
      safePatternMatch.message,
      error.nodes,
      error.source,
      error.positions,
      error.path,
      error.originalError,
      { code: safePatternMatch.code }
    );
  }

  return new GraphQLError(
    translate("auth.generic_error", language),
    error.nodes,
    error.source,
    error.positions,
    error.path,
    error.originalError,
    { code: "INTERNAL_SERVER_ERROR" }
  );
}

function isLocalBackendOrigin(origin: string) {
  try {
    const url = new URL(origin);
    const hostnameIsLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const originPort = Number(url.port || (url.protocol === "https:" ? 443 : 80));

    return hostnameIsLocal && originPort === port;
  } catch {
    return false;
  }
}

function normalizeNextDestination(candidate: unknown) {
  return normalizeMobileSocialCallbackNextDestination(typeof candidate === "string" ? candidate : "/");
}

function toAbsoluteUrl(candidate: string, requestBaseUrl: string) {
  const isAbsolute = /^https?:\/\//i.test(candidate);
  return isAbsolute ? new URL(candidate) : new URL(candidate, requestBaseUrl);
}

function hasGoogleOauthStartConfig() {
  return Boolean(GOOGLE_OAUTH_CLIENT_ID && GOOGLE_OAUTH_CALLBACK_URL && SOCIAL_AUTH_STATE_SECRET);
}

function hasGoogleOauthCallbackConfig() {
  return Boolean(
    GOOGLE_OAUTH_CLIENT_ID
      && GOOGLE_OAUTH_CLIENT_SECRET
      && GOOGLE_OAUTH_CALLBACK_URL
      && SOCIAL_AUTH_STATE_SECRET
  );
}

function hasAppleOauthStartConfig() {
  return Boolean(
    APPLE_OAUTH_CLIENT_ID
      && APPLE_OAUTH_CALLBACK_URL
      && SOCIAL_AUTH_STATE_SECRET
  );
}

function hasAppleOauthCallbackConfig() {
  return Boolean(
    APPLE_OAUTH_CLIENT_ID
      && APPLE_OAUTH_TEAM_ID
      && APPLE_OAUTH_KEY_ID
      && APPLE_OAUTH_PRIVATE_KEY
      && APPLE_OAUTH_CALLBACK_URL
      && SOCIAL_AUTH_STATE_SECRET
  );
}

function createGoogleOAuthAuthorizeUrl(nextDestination: string, context: SocialAuthCallbackContext) {
  const redirectUrl = new URL(GOOGLE_OAUTH_AUTHORIZE_URL);
  const state = signSocialAuthState(
    {
      next: nextDestination,
      context
    },
    SOCIAL_AUTH_STATE_SECRET
  );

  redirectUrl.searchParams.set("client_id", GOOGLE_OAUTH_CLIENT_ID);
  redirectUrl.searchParams.set("redirect_uri", GOOGLE_OAUTH_CALLBACK_URL);
  redirectUrl.searchParams.set("response_type", "code");
  redirectUrl.searchParams.set("scope", GOOGLE_OAUTH_SCOPES);
  redirectUrl.searchParams.set("state", state);
  redirectUrl.searchParams.set("access_type", "offline");
  redirectUrl.searchParams.set("include_granted_scopes", "true");

  return redirectUrl;
}

function createAppleOAuthAuthorizeUrl(nextDestination: string, context: SocialAuthCallbackContext) {
  const redirectUrl = new URL(APPLE_OAUTH_AUTHORIZE_URL);
  const nonce = generateSocialAuthNonce();
  const state = signSocialAuthState(
    {
      next: nextDestination,
      context,
      nonce
    },
    SOCIAL_AUTH_STATE_SECRET
  );

  redirectUrl.searchParams.set("client_id", APPLE_OAUTH_CLIENT_ID);
  redirectUrl.searchParams.set("redirect_uri", APPLE_OAUTH_CALLBACK_URL);
  redirectUrl.searchParams.set("response_type", "code");
  redirectUrl.searchParams.set("response_mode", "form_post");
  redirectUrl.searchParams.set("scope", "name email");
  redirectUrl.searchParams.set("state", state);
  redirectUrl.searchParams.set("nonce", nonce);

  return redirectUrl;
}

function buildFrontendSocialCallbackUrl(provider: "google" | "apple", input: {
  status: "success" | "register_required" | "link_confirmation_required" | "password_reset_required" | "error";
  context?: SocialAuthCallbackContext;
  nextDestination: string;
  email?: string;
  providerEmailVerified?: boolean;
  name?: string;
  providerSubject?: string;
  error?: string;
  pendingLinkToken?: string;
  pendingRegistrationToken?: string;
  sessionToken?: string;
  accountId?: string;
}) {
  const callbackBaseUrl = input.context === "mobile" ? mobileAppBaseUrl : frontendBaseUrl;
  return buildMobileSocialCallbackUrl(provider, input, callbackBaseUrl);
}

// Retired mobile clients must learn about the update even with stale cookies
// or when the application database is unavailable.
app.use("/v0_13/graphql", createLegacyAppUpdateRouter());

app.get("/ready", createReadinessHandler(createDatabasePing(pool)));
app.use(cookieParser(sessionSecret));

app.use((req, res, next) => {
  if (req.path === APPLE_OAUTH_CALLBACK_ROUTE) {
    next();
    return;
  }

  cors({
    credentials: true,
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (!isProduction && isLocalBackendOrigin(origin)) {
        callback(null, true);
        return;
      }

      if (corsAllowlist.includes("*") || corsAllowlist.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error(`Origin ${origin} is not allowed by CORS`));
    }
  })(req, res, next);
});

// Consume supported GraphQL request bodies before async session lookup, the
// version check and PostGraphile's schema initialization delay its parser.
const graphqlBodyRouter = express.Router();
graphqlBodyRouter.use((req, _res, next) => {
  graphqlRequestDiagnostics.set(req, {
    method: req.method,
    path: req.path,
    contentType: req.get("content-type"),
    contentLength: req.get("content-length"),
    readableAtMiddlewareEntry: req.readable,
    readableEndedAtMiddlewareEntry: req.readableEnded,
    completeAtMiddlewareEntry: req.complete,
    destroyedAtMiddlewareEntry: req.destroyed
  });
  next();
}, ...createGraphqlBodyParser());

graphqlBodyRouter.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = (error as { status?: unknown } | null)?.status;
  const statusCode = typeof status === "number" && status >= 400 && status < 600 ? status : 500;
  if (statusCode >= 500) reportExpressError(error, req, res, () => {});
  const sanitized = sanitizeGraphQLError(new GraphQLError("Invalid GraphQL request body"), req);
  res.status(statusCode).json({ errors: [sanitized] });
});
app.use("/graphql", graphqlBodyRouter);
app.use(createAuthSessionMiddleware(pool));

app.get("/auth/:provider/start", (req, res) => {
  const provider = req.params.provider;

  if (provider !== "google" && provider !== "apple") {
    res.status(404).json({ error: translate("auth.unsupported_social_provider", getLanguage(req)) });
    return;
  }

  const nextDestination = normalizeNextDestination(req.query.next);
  const context = normalizeSocialAuthCallbackContext(typeof req.query.context === "string" ? req.query.context : undefined);
  if (provider === "google") {
    if (!hasGoogleOauthStartConfig()) {
      res.status(501).json({
        error: "Missing GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CALLBACK_URL, or SOCIAL_AUTH_STATE_SECRET configuration"
      });
      return;
    }

    const redirectUrl = createGoogleOAuthAuthorizeUrl(nextDestination, context);
    res.redirect(302, redirectUrl.toString());
    return;
  }

  if (!hasAppleOauthStartConfig()) {
    res.status(501).json({
      error: "Missing APPLE_OAUTH_CLIENT_ID, APPLE_OAUTH_CALLBACK_URL, or SOCIAL_AUTH_STATE_SECRET configuration"
    });
    return;
  }

  const redirectUrl = createAppleOAuthAuthorizeUrl(nextDestination, context);

  res.redirect(302, redirectUrl.toString());
});

app.get("/auth/google/callback", async (req, res) => {
  const language = getLanguage(req);

  if (!hasGoogleOauthCallbackConfig()) {
    res.status(501).json({
      error: "Missing GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_CALLBACK_URL, or SOCIAL_AUTH_STATE_SECRET configuration"
    });
    return;
  }

  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";

  if (!code || !state) {
    const callbackUrl = buildFrontendSocialCallbackUrl("google", {
      status: "error",
      context: "web",
      nextDestination: "/",
      error: translate("auth.missing_oauth_params", language)
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  const result = await handleGoogleCallback({
    pool,
    code,
    state,
    language,
    stateSecret: SOCIAL_AUTH_STATE_SECRET,
    clientId: GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: GOOGLE_OAUTH_CLIENT_SECRET,
    callbackUrl: GOOGLE_OAUTH_CALLBACK_URL
  });

  if (result.kind === "success") {
    try {
      const nextSession = await createSessionForAccount(pool, {
        accountId: result.accountId,
        role: "identified_account"
      });

      res.cookie(SESSION_COOKIE_NAME, nextSession.sessionToken, getSessionCookieOptions());
      const callbackUrl = buildFrontendSocialCallbackUrl("google", {
        status: "success",
        context: result.clientContext,
        nextDestination: result.nextDestination,
        sessionToken: nextSession.sessionToken,
        accountId: result.accountId
      });
      res.redirect(302, callbackUrl.toString());
      return;
    } catch (error) {
      await logWebApiError("[auth] Failed to create session after Google callback", error, {
        context: "google_callback_session_create",
        metadata: {
          accountId: result.accountId
        }
      });

      const callbackUrl = buildFrontendSocialCallbackUrl("google", {
        status: "error",
        context: result.clientContext,
        nextDestination: result.nextDestination,
        error: translate("auth.could_not_create_session", language)
      });
      res.redirect(302, callbackUrl.toString());
      return;
    }
  }

  if (result.kind === "register_required") {
    const pendingRegistrationToken = SOCIAL_AUTH_STATE_SECRET
      ? signPendingRegistrationToken(
          {
            provider: "google",
            providerSubject: result.providerSubject,
            providerEmail: result.email,
            providerEmailVerified: result.providerEmailVerified,
            next: result.nextDestination
          },
          SOCIAL_AUTH_STATE_SECRET
        )
      : undefined;

    const callbackUrl = buildFrontendSocialCallbackUrl("google", {
      status: "register_required",
      context: result.clientContext,
      nextDestination: result.nextDestination,
      email: result.email,
      providerEmailVerified: result.providerEmailVerified,
      name: result.name,
      providerSubject: result.providerSubject,
      pendingRegistrationToken
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  if (result.kind === "link_confirmation_required") {
    const pendingLinkToken = SOCIAL_AUTH_STATE_SECRET
      ? signPendingLinkToken({
          provider: "google",
          providerSubject: result.providerSubject,
          providerEmail: result.email,
          providerEmailVerified: result.providerEmailVerified,
          next: result.nextDestination,
        }, SOCIAL_AUTH_STATE_SECRET)
      : undefined;
    const callbackUrl = buildFrontendSocialCallbackUrl("google", {
      status: "link_confirmation_required",
      context: result.clientContext,
      nextDestination: result.nextDestination,
      email: result.email,
      providerEmailVerified: result.providerEmailVerified,
      name: result.name,
      providerSubject: result.providerSubject,
      pendingLinkToken
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }
  if (result.kind === "password_reset_required") {
    const callbackUrl = buildFrontendSocialCallbackUrl("google", {
      status: "password_reset_required",
      context: result.clientContext,
      nextDestination: result.nextDestination,
      email: result.email,
      name: result.name,
      providerSubject: result.providerSubject
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  const callbackUrl = buildFrontendSocialCallbackUrl("google", {
    status: "error",
    context: result.clientContext,
    nextDestination: result.nextDestination,
    error: result.errorMessage
  });
  res.redirect(302, callbackUrl.toString());
});

app.get(APPLE_OAUTH_CALLBACK_ROUTE, (req, res) => {
  res.status(405).json({
    error: translate("auth.method_not_allowed_apple_callback", getLanguage(req))
  });
});

app.post(APPLE_OAUTH_CALLBACK_ROUTE, express.urlencoded({ extended: false }), async (req, res) => {
  const language = getLanguage(req);

  if (!hasAppleOauthCallbackConfig()) {
    res.status(501).json({
      error: "Missing APPLE_OAUTH_CLIENT_ID, APPLE_OAUTH_TEAM_ID, APPLE_OAUTH_KEY_ID, APPLE_OAUTH_PRIVATE_KEY, APPLE_OAUTH_CALLBACK_URL, or SOCIAL_AUTH_STATE_SECRET configuration"
    });
    return;
  }

  const code = typeof req.body?.code === "string" ? req.body.code : "";
  const state = typeof req.body?.state === "string" ? req.body.state : "";
  const userPayload = typeof req.body?.user === "string" ? req.body.user : undefined;

  if (!code || !state) {
    const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
      status: "error",
      context: "web",
      nextDestination: "/",
      error: translate("auth.missing_oauth_params", language)
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  const result = await handleAppleCallback({
    pool,
    code,
    state,
    language,
    userPayload,
    stateSecret: SOCIAL_AUTH_STATE_SECRET,
    clientId: APPLE_OAUTH_CLIENT_ID,
    teamId: APPLE_OAUTH_TEAM_ID,
    keyId: APPLE_OAUTH_KEY_ID,
    privateKey: APPLE_OAUTH_PRIVATE_KEY,
    callbackUrl: APPLE_OAUTH_CALLBACK_URL
  });

  if (result.kind === "success") {
    try {
      const nextSession = await createSessionForAccount(pool, {
        accountId: result.accountId,
        role: "identified_account"
      });

      res.cookie(SESSION_COOKIE_NAME, nextSession.sessionToken, getSessionCookieOptions());
      const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
        status: "success",
        context: result.clientContext,
        nextDestination: result.nextDestination,
        sessionToken: nextSession.sessionToken,
        accountId: result.accountId
      });
      res.redirect(302, callbackUrl.toString());
      return;
    } catch (error) {
      await logWebApiError("[auth] Failed to create session after Apple callback", error, {
        context: "apple_callback_session_create",
        metadata: {
          accountId: result.accountId
        }
      });

      const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
        status: "error",
        context: result.clientContext,
        nextDestination: result.nextDestination,
        error: translate("auth.could_not_create_session", language)
      });
      res.redirect(302, callbackUrl.toString());
      return;
    }
  }

  if (result.kind === "register_required") {
    const pendingRegistrationToken = SOCIAL_AUTH_STATE_SECRET
      ? signPendingRegistrationToken(
          {
            provider: "apple",
            providerSubject: result.providerSubject,
            providerEmail: result.email,
            providerEmailVerified: result.providerEmailVerified,
            next: result.nextDestination
          },
          SOCIAL_AUTH_STATE_SECRET
        )
      : undefined;

    const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
      status: "register_required",
      context: result.clientContext,
      nextDestination: result.nextDestination,
      email: result.email,
      name: result.name,
      providerSubject: result.providerSubject,
      pendingRegistrationToken
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  if (result.kind === "link_confirmation_required") {
    const pendingLinkToken = SOCIAL_AUTH_STATE_SECRET
      ? signPendingLinkToken({
          provider: "apple",
          providerSubject: result.providerSubject,
          providerEmail: result.email,
          providerEmailVerified: result.providerEmailVerified,
          next: result.nextDestination,
        }, SOCIAL_AUTH_STATE_SECRET)
      : undefined;
    const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
      status: "link_confirmation_required",
      context: result.clientContext,
      nextDestination: result.nextDestination,
      email: result.email,
      name: result.name,
      providerSubject: result.providerSubject,
      pendingLinkToken
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  if (result.kind === "password_reset_required") {
    const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
      status: "password_reset_required",
      context: result.clientContext,
      nextDestination: result.nextDestination,
      email: result.email,
      name: result.name,
      providerSubject: result.providerSubject
    });
    res.redirect(302, callbackUrl.toString());
    return;
  }

  const callbackUrl = buildFrontendSocialCallbackUrl("apple", {
    status: "error",
    context: result.clientContext,
    nextDestination: result.nextDestination,
    error: result.errorMessage
  });
  res.redirect(302, callbackUrl.toString());
});

// SQL functions in app_public (for example createCampaign and addCampaignModerationNote)
// are exposed as GraphQL mutations by PostGraphile.
const postgraphileMiddleware = postgraphile(
  DATABASE_URL,
  process.env.GRAPHILE_SCHEMA ?? "app_public",
  {
    pluginHook,
    subscriptions: true,
    simpleSubscriptions: true,
    graphileBuildOptions: {
      pgSubscriptionPrefix: ""
    },
    // Subscriptions share HTTP's cookie/Bearer session authentication.
    websocketMiddlewares: [
      cookieParser(sessionSecret),
      createAuthSessionMiddleware(pool)
    ],
    graphiql: allowGraphiql,
    enhanceGraphiql: allowGraphiql,
    dynamicJson: true,
    watchPg,
    setofFunctionsContainNulls: false,
    ignoreRBAC: false,
    ignoreIndexes: false,
    appendPlugins: [createAuthGraphqlPlugin(pool)],
    handleErrors: (errors, req) => {
      const requestDiagnostic = graphqlRequestDiagnostics.get(req);
      const requestState = {
        readable: req.readable,
        readableEnded: req.readableEnded,
        complete: req.complete,
        destroyed: req.destroyed,
        bodyParsed: Boolean((req as IncomingMessage & { _body?: boolean })._body)
      };
      for (const error of errors) {
        console.error("[postgraphile] GraphQL request failed", {
          ...toLoggedError(error),
          request: requestDiagnostic ?? { diagnostic: "missing GraphQL request snapshot" },
          requestState
        });
        void logWebApiError("GraphQL request failed", error, {
          path: error.path,
          extensions: error.extensions,
          originalError: toLoggedError(error).originalError,
          request: requestDiagnostic,
          requestState
        });
      }

      return errors.map(error => {
        const sanitized = sanitizeGraphQLError(error, req);
        reportGraphqlError(error, sanitized.extensions?.code);
        return sanitized;
      });
    },
    pgSettings: req => {
      const session = (
        req as express.Request & {
          authSession?: {
            accountId: string;
            role: string;
          } | null;
        }
      ).authSession ?? null;

      if (session) {
        return {
          role: session.role,
          "jwt.claims.role": session.role,
          "jwt.claims.account_id": session.accountId,
          "jwt.claims.session_id": session.sessionId
        };
      }

      const canUseDevHeaders = allowDevAuthHeaders && process.env.NODE_ENV !== "production";
      const accountIdHeader = canUseDevHeaders ? String(req.headers["x-account-id"] ?? "") : "";
      const requestedRole = canUseDevHeaders
        ? String(req.headers["x-role"] ?? process.env.PG_DEFAULT_ROLE ?? "anonymous")
        : "anonymous";
      const role = ALLOWED_PG_ROLES.has(requestedRole) ? requestedRole : "anonymous";

      return {
        role,
        "jwt.claims.role": role,
        "jwt.claims.account_id": accountIdHeader
      };
    },
    additionalGraphQLContextFromRequest: async (req, res) => ({
      expressReq: req as express.Request,
      expressRes: res as express.Response
    })
  }
);

app.post("/auth/social/confirm-link", express.json(), async (req, res) => {
  const language = getLanguage(req);

  if (!req.authSession) {
    res.status(401).json({ error: translate("auth.authentication_required", language) });
    return;
  }

  const rawToken = typeof req.body?.pendingLinkToken === "string" ? req.body.pendingLinkToken : "";
  if (!rawToken) {
    res.status(400).json({ error: translate("auth.missing_pending_link_token", language) });
    return;
  }

  const pending = verifyPendingLinkToken(rawToken, SOCIAL_AUTH_STATE_SECRET);
  if (!pending) {
    res.status(400).json({ error: translate("auth.invalid_pending_link_token", language) });
    return;
  }

  try {
    await pool.query(CONFIRM_SOCIAL_LINK_SQL, [
      req.authSession.accountId,
      req.authSession.sessionId,
      pending.provider,
      pending.providerSubject,
      pending.providerEmail,
      pending.providerEmailVerified,
    ]);
    res.status(200).json({ status: "linked" });
  } catch (error) {
    await logWebApiError("[auth] Failed to confirm pending social link", error, {
      context: "confirm_pending_link",
    });
    res.status(400).json({ error: translate("auth.failed_to_link_identity", language) });
  }
});

app.post("/auth/social/complete-registration", express.json(), async (req, res) => {
  const language = getLanguage(req);
  const rawToken = typeof req.body?.pendingRegistrationToken === "string" ? req.body.pendingRegistrationToken : "";
  if (!rawToken) {
    res.status(400).json({ error: translate("auth.missing_pending_registration_token", language) });
    return;
  }

  const pending = verifyPendingRegistrationToken(rawToken, SOCIAL_AUTH_STATE_SECRET);
  if (!pending) {
    res.status(400).json({ error: translate("auth.invalid_pending_registration_token", language) });
    return;
  }

  try {
    const { rows } = await pool.query<{ account_id: string | null; resolution: string }>(
      RESOLVE_EXTERNAL_IDENTITY_SQL,
      [pending.provider, pending.providerSubject, pending.providerEmail, pending.providerEmailVerified]
    );

    const resolution = rows[0];
    if (!resolution || resolution.resolution !== "subject_match" || !resolution.account_id) {
      res.status(400).json({ error: translate("auth.social_identity_not_linked", language) });
      return;
    }

    const nextSession = await createSessionForAccount(pool, {
      accountId: resolution.account_id,
      role: "identified_account"
    });

    res.cookie(SESSION_COOKIE_NAME, nextSession.sessionToken, getSessionCookieOptions());
    res.status(200).json({ status: "authenticated", next: pending.next });
  } catch (error) {
    await logWebApiError("[auth] Failed to complete social registration", error, {
      context: "complete_social_registration"
    });
    res.status(500).json({ error: translate("auth.failed_to_complete_registration", language) });
  }
});

app.post("/auth/mobile/social/complete-registration", express.json(), async (req, res) => {
  const language = getLanguage(req);
  const rawToken = typeof req.body?.pendingRegistrationToken === "string" ? req.body.pendingRegistrationToken : "";
  const displayName = typeof req.body?.displayName === "string" ? req.body.displayName.trim() : "";
  const submittedIdentifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const preferredLanguage = req.body?.preferredLanguage === "en" ? "en" : "fr";

  if (!rawToken) {
    res.status(400).json({ error: translate("auth.missing_pending_registration_token", language) });
    return;
  }

  const pending = verifyPendingRegistrationToken(rawToken, SOCIAL_AUTH_STATE_SECRET);
  if (!pending) {
    res.status(400).json({ error: translate("auth.invalid_pending_registration_token", language) });
    return;
  }

  const providerEmail = pending.providerEmail.trim().toLowerCase();
  const identifier = pending.providerEmailVerified ? providerEmail : submittedIdentifier || providerEmail;
  if (!displayName || !identifier || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
    res.status(400).json({ error: translate("auth.failed_to_complete_registration", language) });
    return;
  }
  if (pending.providerEmailVerified && submittedIdentifier && submittedIdentifier !== providerEmail) {
    res.status(400).json({ error: translate("auth.failed_to_complete_registration", language) });
    return;
  }
  const passwordMinimumLength = Number(process.env.PASSWORD_MIN_LENGTH ?? 8);
  if (password && password.length < passwordMinimumLength) {
    res.status(400).json({ error: translate("auth.password_too_short", language, { minLength: passwordMinimumLength }) });
    return;
  }

  try {
    await pool.query(
      REGISTER_LOCAL_ACCOUNT_WITH_SOCIAL_IDENTITY_SQL,
      [
        identifier,
        displayName,
        password || null,
        pending.provider,
        pending.providerSubject,
        providerEmail || null,
        pending.providerEmailVerified,
        preferredLanguage,
        24 * 60 * 60 * 1000
      ]
    );

    const { rows } = await pool.query<{ account_id: string | null; resolution: string }>(
      RESOLVE_EXTERNAL_IDENTITY_SQL,
      [pending.provider, pending.providerSubject, pending.providerEmail, pending.providerEmailVerified]
    );
    const resolution = rows[0];
    if (!resolution || resolution.resolution !== "subject_match" || !resolution.account_id) {
      res.status(400).json({ error: translate("auth.failed_to_complete_registration", language) });
      return;
    }

    const nextSession = await createSessionForAccount(pool, {
      accountId: resolution.account_id,
      role: "identified_account"
    });
    res.status(200).json({
      status: "authenticated",
      sessionToken: nextSession.sessionToken,
      accountId: resolution.account_id,
      next: pending.next
    });
  } catch (error) {
    await logWebApiError("[auth] Failed to complete mobile social registration", error, {
      context: "complete_mobile_social_registration"
    });
    res.status(400).json({ error: translate("auth.failed_to_complete_registration", language) });
  }
});

// App version gate: enforces the server-side minimum version for mobile
// clients that report their version. Requests without an `x-app-version`
// header (web, internal tooling) are never blocked. The mobile app fetches the
// floor via the `/health` REST endpoint (below) rather than GraphQL, so a too-old
// client always learns the required version and can show a graceful
// update-required screen. This gate is a backstop for clients that skip that
// check and still issue GraphQL operations.
app.use("/graphql", createGraphqlVersionGate(() => getAppVersionFloor(pool)));

app.use(postgraphileMiddleware);

app.get("/health", async (_req, res) => {
  const floor = await getAppVersionFloor(pool);
  res.status(200).json({ status: "ok", appVersionPolicy: floor });
});

app.use(reportExpressError);

// Upgrade the HTTP server to handle WebSocket connections for GraphQL subscriptions.
const httpServer = createServer(app);
enhanceHttpServerWithSubscriptions(httpServer, postgraphileMiddleware);

let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const deadline = setTimeout(() => { void flushMonitoring().finally(() => process.exit(1)); }, 5000);
    deadline.unref();
    httpServer.close(() => {
      void pool.end().finally(async () => {
        await flushMonitoring();
        clearTimeout(deadline);
        process.exit(0);
      });
    });
  });
}

httpServer.listen(port, () => {
  // Keep logs concise for local bootstrap.
  console.log(`PostGraphile server listening on http://localhost:${port}/graphiql`);
  void logWebApiInfo("PostGraphile server listening", {
    port,
    graphiql: allowGraphiql,
    watchPg
  });
});

