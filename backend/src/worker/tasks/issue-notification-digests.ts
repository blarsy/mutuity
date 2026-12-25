import type { Task } from "graphile-worker";
import { Client } from "pg";

import { logWorkerError, logWorkerInfo } from "../../logging/operationalLogger.js";

type IssueNotificationDigestsPayload = {
  nowIso?: string;
};

type DigestItemPayload = {
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
};

export type PendingDigestItem = {
  id: string;
  event_category: string;
  payload: DigestItemPayload | null;
  created_at: string;
};

export type DigestListingDetail = {
  digest_item_id: string;
  event_category: "new_resource_added" | "new_need_added";
  listing_id: string;
  listing_title: string;
  image_url: string | null;
  creator_account_id: string;
  creator_display_name: string | null;
};

type PendingDigestAccount = {
  account_id: string;
  recipient_email: string;
  locale: string;
  item_ids: string[] | string;
  items: PendingDigestItem[] | string | null;
};

const GET_PENDING_DIGEST_ACCOUNTS_SQL =
  "select * from app_private.get_pending_delivery_digest_accounts($1::timestamptz, $2::integer);";

const SUPPRESS_INVALID_DIGEST_ITEMS_SQL =
  "select app_private.suppress_invalid_discovery_digest_items($1::uuid, $2::uuid[]) as invalid_ids;";

const GET_DIGEST_LISTING_DETAILS_SQL =
  "select * from app_private.get_digest_listing_details($1::uuid, $2::uuid[]);";

const QUEUE_DIGEST_MAIL_SQL = "select app_private.queue_notification_digest_mail($1::uuid, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb) as mail_id;";

function normalizeStringArray(value: string[] | string): string[] {
  if (Array.isArray(value)) {
    return value;
  }

  if (typeof value !== "string") {
    return [];
  }

  const trimmed = value.trim();

  if (trimmed.length < 2 || trimmed[0] !== "{" || trimmed[trimmed.length - 1] !== "}") {
    return [];
  }

  return trimmed.slice(1, -1).split(",").map(entry => entry.replace(/^"|"$/g, "")).filter(Boolean);
}

function normalizeDigestItems(value: PendingDigestItem[] | string | null): PendingDigestItem[] {
  if (Array.isArray(value)) {
    return value;
  }

  if (!value || typeof value !== "string") {
    return [];
  }

  try {
    const parsed = JSON.parse(value) as PendingDigestItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function sectionTitle(category: string, locale: string) {
  const isFrench = locale === "fr";

  switch (category) {
    case "new_resource_added":
      return isFrench ? "Nouvelles ressources" : "New resources";
    case "new_need_added":
      return isFrench ? "Nouveaux besoins" : "New needs";
    case "unread_notifications":
      return isFrench ? "Notifications non lues" : "Unread notifications";
    case "new_chat_message_received":
      return isFrench ? "Messages de chat non lus" : "Unread chat messages";
    default:
      return category;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

function mailSiteOrigin(): string {
  const configuredUrl = process.env.MAIL_WEB_APP_URL?.trim() || "http://localhost:3000";
  const parsed = new URL(configuredUrl);
  const isLocalHttp = parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  if ((parsed.protocol !== "https:" && !isLocalHttp) || parsed.username || parsed.password) {
    throw new Error("MAIL_WEB_APP_URL must be a public HTTPS origin (HTTP is allowed only for localhost).");
  }
  return parsed.origin;
}

function buildPublicListingUrl(origin: string, kind: "resource" | "need", id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("Invalid listing ID in digest presentation data.");
  }
  return new URL(`/app/${kind === "resource" ? "resources" : "needs"}/${id}`, origin).toString();
}

function buildPublicAccountUrl(origin: string, id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("Invalid creator ID in digest presentation data.");
  }
  return new URL(`/app/accounts/${id}`, origin).toString();
}

function safeImageUrl(value: string | null): string | null {
  if (!value || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function buildDigestContent(
  locale: string,
  items: PendingDigestItem[],
  listingDetails: Map<string, DigestListingDetail> = new Map(),
  siteOrigin = mailSiteOrigin()
) {
  const grouped = new Map<string, PendingDigestItem[]>();

  for (const item of items) {
    const bucket = grouped.get(item.event_category) ?? [];
    bucket.push(item);
    grouped.set(item.event_category, bucket);
  }

  const intro = locale === "fr"
    ? "Voici votre résumé Tope-là des nouvelles informations en attente."
    : "Here is your Tope-là summary of pending new information.";
  const subject = locale === "fr" ? "Votre résumé Tope-là" : "Your Tope-là summary";
  const textLines = [subject, "", intro, ""];
  const htmlSections = [`<p>${intro}</p>`];

  for (const [category, categoryItems] of grouped.entries()) {
    const heading = sectionTitle(category, locale);
    textLines.push(`${heading}:`);

    const htmlItems: string[] = [];

    for (const item of categoryItems) {
      const listing = listingDetails.get(item.id);
      if (listing && (category === "new_resource_added" || category === "new_need_added")) {
        const kind = category === "new_resource_added" ? "resource" : "need";
        const title = listing.listing_title;
        const listingUrl = buildPublicListingUrl(siteOrigin, kind, listing.listing_id);
        const creatorName = listing.creator_display_name?.trim()
          || (locale === "fr" ? "Un membre" : "A member");
        const creatorUrl = buildPublicAccountUrl(siteOrigin, listing.creator_account_id);
        const imageUrl = safeImageUrl(listing.image_url);
        const byLabel = locale === "fr" ? "Par" : "By";
        textLines.push(`- ${title} — ${byLabel} ${creatorName}`, `  ${listingUrl}`, `  ${creatorUrl}`);
        const image = imageUrl
          ? `<td width="120" valign="top" style="padding:0 16px 0 0;"><a href="${escapeHtml(listingUrl)}" style="text-decoration:none;"><img src="${escapeHtml(imageUrl)}" width="120" alt="${escapeHtml(title)}" style="display:block;width:120px;height:auto;max-width:100%;border:0;border-radius:6px;"></a></td>`
          : "";
        htmlItems.push(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;border:1px solid #e2e8f0;border-radius:8px;"><tbody><tr>${image}<td valign="middle" style="padding:12px 16px;"><h3 style="margin:0 0 8px;font-size:16px;line-height:1.4;"><a href="${escapeHtml(listingUrl)}" style="color:#173b2b;text-decoration:underline;">${escapeHtml(title)}</a></h3><p style="margin:0;font-size:14px;line-height:1.5;color:#475569;">${escapeHtml(byLabel)} <a href="${escapeHtml(creatorUrl)}" style="color:#334155;text-decoration:underline;">${escapeHtml(creatorName)}</a></p></td></tr></tbody></table>`
        );
        continue;
      }

      const title = item.payload?.title?.trim() || heading;
      const body = item.payload?.body?.trim() || "";
      textLines.push(body ? `- ${title}: ${body}` : `- ${title}`);
      htmlItems.push(`<li><strong>${escapeHtml(title)}</strong>${body ? `: ${escapeHtml(body)}` : ""}</li>`);
    }

    textLines.push("");
    htmlSections.push(`<section><h2>${escapeHtml(heading)}</h2>${category === "new_resource_added" || category === "new_need_added"
      ? htmlItems.join("")
      : `<ul>${htmlItems.join("")}</ul>`}</section>`);
  }

  return {
    subject,
    text: textLines.join("\n").trim(),
    html: htmlSections.join("")
  };
}

export const issueNotificationDigestsTask: Task = async payload => {
  const typedPayload = (payload ?? {}) as IssueNotificationDigestsPayload;
  const now = typedPayload.nowIso ? new Date(typedPayload.nowIso) : new Date();
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("Missing DATABASE_URL.");
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    const batchSize = Math.max(1, Number(process.env.NOTIFICATION_DIGEST_BATCH_SIZE ?? 100));
    const result = await client.query<PendingDigestAccount>(GET_PENDING_DIGEST_ACCOUNTS_SQL, [
      now.toISOString(),
      batchSize
    ]);

    let queuedCount = 0;
    let skippedCount = 0;

    for (const account of result.rows) {
      const originalIds = normalizeStringArray(account.item_ids);
      const originalItems = normalizeDigestItems(account.items);

      if (originalIds.length === 0 || originalItems.length !== originalIds.length
        || new Set(originalIds).size !== originalIds.length
        || originalItems.some(item => !originalIds.includes(item.id))
        || new Set(originalItems.map(item => item.id)).size !== originalIds.length) {
        skippedCount += 1;
        continue;
      }

      const checked = await client.query<{ invalid_ids: string[] | string }>(SUPPRESS_INVALID_DIGEST_ITEMS_SQL, [
        account.account_id, originalIds
      ]);
      if (!checked.rows[0] || checked.rows[0].invalid_ids == null) {
        throw new Error("Digest discovery validation returned no result");
      }
      if (!Array.isArray(checked.rows[0].invalid_ids)
        && !/^\{(?:[0-9a-fA-F",-]*)\}$/.test(checked.rows[0].invalid_ids)) {
        throw new Error("Digest discovery validation returned invalid IDs");
      }
      const invalid = new Set(normalizeStringArray(checked.rows[0].invalid_ids));
      let itemIds = originalIds.filter(id => !invalid.has(id));
      let items = originalItems.filter(item => !invalid.has(item.id));
      if (itemIds.length === 0) {
        skippedCount += 1;
        continue;
      }

      const discoveryItems = items.filter(item =>
        item.event_category === "new_resource_added" || item.event_category === "new_need_added"
      );
      const listingDetails = new Map<string, DigestListingDetail>();
      if (discoveryItems.length > 0) {
        const detailResult = await client.query<DigestListingDetail>(GET_DIGEST_LISTING_DETAILS_SQL, [
          account.account_id,
          discoveryItems.map(item => item.id)
        ]);
        for (const detail of detailResult.rows) listingDetails.set(detail.digest_item_id, detail);

        const missingItems = discoveryItems.filter(item => !listingDetails.has(item.id));
        if (missingItems.length > 0) {
          const rechecked = await client.query<{ invalid_ids: string[] | string }>(SUPPRESS_INVALID_DIGEST_ITEMS_SQL, [
            account.account_id,
            missingItems.map(item => item.id)
          ]);
          if (!rechecked.rows[0] || rechecked.rows[0].invalid_ids == null) {
            throw new Error("Digest listing presentation validation returned no result");
          }
          const newlyInvalid = new Set(normalizeStringArray(rechecked.rows[0].invalid_ids));
          const stillMissing = missingItems.filter(item => !newlyInvalid.has(item.id));
          if (stillMissing.length > 0) {
            // Fail closed and retry on the next digest tick if a listing changed
            // between the validity check and presentation lookup.
            skippedCount += 1;
            continue;
          }
          itemIds = itemIds.filter(id => !newlyInvalid.has(id));
          items = items.filter(item => !newlyInvalid.has(item.id));
          if (itemIds.length === 0) {
            skippedCount += 1;
            continue;
          }
        }
      }

      const content = buildDigestContent(account.locale, items, listingDetails);
      const queuedDigestMailResult = await client.query<{ mail_id: string | null }>(QUEUE_DIGEST_MAIL_SQL, [
        account.account_id,
        account.recipient_email,
        content.subject,
        content.text,
        content.html,
        account.locale,
        {
          digest_item_ids: itemIds,
          digest_items: items,
          issued_at: now.toISOString()
        }
      ]);

      if (!queuedDigestMailResult.rows[0]?.mail_id) {
        skippedCount += 1;
        continue;
      }

      queuedCount += 1;
    }

    await logWorkerInfo(
      `[worker] issue_notification_digests tick at ${now.toISOString()} (accounts=${result.rows.length}, queued=${queuedCount}, skipped=${skippedCount})`,
      {
        task: "issue_notification_digests",
        accounts: result.rows.length,
        queued: queuedCount,
        skipped: skippedCount
      }
    );
  } catch (error) {
    await logWorkerError("[worker] issue_notification_digests task failed", error, {
      task: "issue_notification_digests"
    });
    throw error;
  } finally {
    await client.end();
  }
};