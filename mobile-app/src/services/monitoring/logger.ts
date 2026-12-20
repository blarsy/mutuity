import Constants from "expo-constants";
import { captureAppError } from "./sentry";
import { safeLogCode, type UserActionErrorCode } from "./privacy";

export interface AppLogEntry {
  level: "debug" | "info" | "warn" | "error";
  message: string;
  details?: unknown;
}

/** Raw errors are available only in local development and may contain sensitive data. */
export function logUserActionError(code: UserActionErrorCode, error: unknown): void {
  const safeCode = safeLogCode(code);
  captureAppError(safeCode, error);
  if (__DEV__ && Constants.expoConfig?.extra?.appSettings?.targetEnv === "local") {
    console.error("[mobile:error]", safeCode, error);
  } else {
    console.error("[mobile:error]", safeCode);
  }
}

export function logAppEvent(entry: AppLogEntry): void {
  const prefix = `[mobile:${entry.level}]`;

  if (entry.level === "error") {
    captureAppError(entry.message, entry.details);
    console.error(prefix, entry.message, entry.details ?? "");
    return;
  }

  if (entry.level === "warn") {
    console.warn(prefix, entry.message, entry.details ?? "");
    return;
  }

  if (entry.level === "debug") {
    console.debug(prefix, entry.message, entry.details ?? "");
    return;
  }

  console.info(prefix, entry.message, entry.details ?? "");
}
