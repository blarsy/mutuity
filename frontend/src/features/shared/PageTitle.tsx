import Head from "next/head";
import { useTranslation } from "react-i18next";

// Route patterns, not URLs: query parameters and private identifiers never enter the title.
export const pageTitleKeys: Record<string, string> = {
  "/": "home",
  "/app": "search",
  "/search": "search",
  "/login": "login",
  "/register": "register",
  "/restore-access": "restoreAccess",
  "/verify-email": "verifyEmail",
  "/confirm-email-change": "confirmEmailChange",
  "/auth/apple/callback": "authCallback",
  "/auth/google/callback": "authCallback",
  "/collective": "collective",
  "/support": "support",
  "/privacy": "privacy",
  "/terms": "terms",
  "/needs": "needs",
  "/needs/[needId]": "need",
  "/needs/create": "createNeed",
  "/needs/manage": "manageNeeds",
  "/resources": "resources",
  "/resources/[resourceId]": "resource",
  "/resources/create": "createResource",
  "/resources/manage": "manageResources",
  "/campaigns": "campaigns",
  "/campaigns/[campaignId]": "campaign",
  "/campaigns/[campaignId]/moderation": "campaignModeration",
  "/campaigns/create": "createCampaign",
  "/campaigns/triage": "campaignNeedTriage",
  "/campaigns/resource-triage": "campaignResourceTriage",
  "/accounts/[accountId]": "account",
  "/admin": "admin",
  "/admin/[section]": "admin",
  "/grants/[id]": "grant",
  "/bids": "bids",
  "/claims": "claims",
  "/chat": "chat",
  "/contribution": "contribution",
  "/notifications": "notifications",
  "/preferences": "preferences",
  "/profile": "profile",
  "/change-password": "changePassword",
  "/_error": "error",
  "/404": "notFound",
  "/500": "error"
};

const adminSections = new Set([
  "accounts", "bids", "resources", "needs", "claims", "notifications", "mails", "campaigns", "grants", "reports", "logs"
]);

export function normalizePageRoute(pathname: string) {
  return pathname.startsWith("/app/") ? pathname.slice(4) : pathname;
}

export function PageTitle({ pathname, section }: { pathname: string; section?: string | string[] }) {
  const { t } = useTranslation("pageTitles");
  const route = normalizePageRoute(pathname);
  const key = pageTitleKeys[route] ?? "notFound";
  const label = route === "/admin/[section]" && typeof section === "string" && adminSections.has(section)
    ? `${t("admin")}: ${t(`adminSections.${section}`)}`
    : t(key);

  return <Head><title>{`${label} | Tope-là`}</title></Head>;
}