import { captureException } from "@sentry/core";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { isWriteErrorCode, type WriteErrorCode } from "./writeErrorCodes";

const reported = new WeakSet<object>();

/** Report handled write failures without sending raw error messages or payloads. */
export function reportWriteError(code: WriteErrorCode, original: unknown): void {
  if (!isWriteErrorCode(code)) return;
  const identities: object[] = [];
  if ((typeof original === "object" && original !== null) || typeof original === "function") identities.push(original);
  if (CombinedGraphQLErrors.is(original)) identities.push(...original.errors);
  if (identities.some(identity => reported.has(identity))) return;
  identities.forEach(identity => reported.add(identity));
  const environment = process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
  if (process.env.NODE_ENV === "development" && (!environment || /^(local|development)$/i.test(environment))) {
    console.error("[write-error]", code, original);
  }

  const error = new Error("Application write failed (details removed)");
  if (original instanceof Error && original.stack) {
    error.stack = `${error.name}: ${error.message}\n${original.stack.split("\n").slice(1).join("\n")}`;
  }
  try {
    captureException(error, {
      tags: { web_error_code: code },
      fingerprint: ["{{ default }}", code]
    });
  } catch {
    // Monitoring must never prevent the caller from displaying its own error.
    console.error("[write-error] monitoring-failed", code);
  }
}