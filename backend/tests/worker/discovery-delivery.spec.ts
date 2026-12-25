import { readFileSync } from "node:fs";
import path from "node:path";

import { deliverAuthEmailsTask } from "../../src/worker/tasks/deliver-auth-emails";
import { deliverPushNotificationsTask } from "../../src/worker/tasks/deliver-push-notifications";
import { issueNotificationDigestsTask } from "../../src/worker/tasks/issue-notification-digests";
import { isMailDeliveryEnabled, sendViaMailgun } from "../../src/mailing/index";
import { sendLivePushNotification } from "../../src/push/index";

const mockQuery = jest.fn();
jest.mock("pg", () => ({ Client: jest.fn().mockImplementation(() => ({
  connect: jest.fn(), end: jest.fn(), query: mockQuery
})) }));
jest.mock("../../src/logging/operationalLogger", () => ({
  logWorkerInfo: jest.fn(), logWorkerError: jest.fn()
}));
jest.mock("../../src/mailing/index", () => ({
  isMailDeliveryEnabled: jest.fn(() => true), sendViaMailgun: jest.fn()
}));
jest.mock("../../src/push/index", () => ({
  isPushDeliveryEnabled: jest.fn(() => true), sendLivePushNotification: jest.fn()
}));

const needId = "10000000-0000-0000-0000-000000000001";
const resourceId = "20000000-0000-0000-0000-000000000002";
const chatId = "30000000-0000-0000-0000-000000000003";
const items = [
  { id: needId, event_category: "new_need_added", payload: { title: "Deleted need", data: { need_id: needId } } },
  { id: resourceId, event_category: "new_resource_added", payload: { title: "Resource", data: { resource_id: resourceId } } },
  { id: chatId, event_category: "new_chat_message_received", payload: { title: "Chat", data: {} } }
];
const taskHelpers = {} as never;

beforeEach(() => {
  process.env.DATABASE_URL = "postgres://unused/mock";
  mockQuery.mockReset();
  jest.mocked(isMailDeliveryEnabled).mockReturnValue(true);
  jest.mocked(sendViaMailgun).mockReset().mockResolvedValue({ id: "mail-provider-id" } as never);
  jest.mocked(sendLivePushNotification).mockReset().mockResolvedValue({ id: "push-provider-id" } as never);
});

afterAll(() => { delete process.env.DATABASE_URL; });

function callsFor(name: string) {
  return mockQuery.mock.calls.filter(([sql]) => (sql as string).includes(name));
}

describe("discovery delivery suppression", () => {
  it("keeps the canonical SQL and self-contained migration identical", () => {
    const root = path.resolve(__dirname, "../../..");
    const canonical = readFileSync(path.join(root, "database/functions/notification/discovery_delivery_suppression.sql"), "utf8").trim();
    const migration = readFileSync(path.join(root, "database/migrations/191_discovery_delivery_suppression.sql"), "utf8").trim();
    expect(migration).toBe(`begin;\n\n${canonical}\n\ncommit;`);
  });

  it("filters only invalid items before rendering and queues the remaining categories", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("get_pending_delivery_digest_accounts")) return { rows: [{
        account_id: "account", recipient_email: "a@example.com", locale: "en",
        item_ids: [needId, resourceId, chatId], items
      }] };
      if (sql.includes("suppress_invalid_discovery_digest_items")) return { rows: [{ invalid_ids: [needId] }] };
      if (sql.includes("get_digest_listing_details")) return { rows: [{
        digest_item_id: resourceId,
        event_category: "new_resource_added",
        listing_id: "20000000-0000-0000-0000-000000000002",
        listing_title: "Resource",
        image_url: null,
        creator_account_id: "40000000-0000-0000-0000-000000000004",
        creator_display_name: "Creator"
      }] };
      if (sql.includes("queue_notification_digest_mail")) return { rows: [{ mail_id: "mail" }] };
      throw new Error(sql);
    });
    await issueNotificationDigestsTask({ nowIso: "2026-01-03T08:00:00Z" }, taskHelpers);
    expect(callsFor("suppress_invalid_discovery_digest_items")[0][1]).toEqual(["account", [needId, resourceId, chatId]]);
    const args = callsFor("queue_notification_digest_mail")[0][1];
    expect(args[2]).not.toContain("Deleted need");
    expect(args[3]).not.toContain("Deleted need");
    expect(args[3]).toContain("Resource");
    expect(args[3]).toContain("Chat");
    expect(args[6].digest_item_ids).toEqual([resourceId, chatId]);
    expect(args[6].digest_items).toEqual(items.slice(1));
  });

  it("does not queue an empty or unverifiable digest", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("get_pending_delivery_digest_accounts")) return { rows: [{
        account_id: "account", recipient_email: "a@example.com", locale: "en", item_ids: [needId], items: [items[0]]
      }] };
      if (sql.includes("suppress_invalid_discovery_digest_items")) return { rows: [{ invalid_ids: [needId] }] };
      throw new Error(sql);
    });
    await issueNotificationDigestsTask({}, taskHelpers);
    expect(callsFor("queue_notification_digest_mail")).toHaveLength(0);
  });

  it("skips a previously rendered mixed digest without broadcasting unrelated items", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_mail_outbox")) return { rows: [{ id: "mail", mail_kind: "notification_digest", recipient_email: "a@example.com" }] };
      if (sql.includes("get_rendered_mail_outbox")) return { rows: [{ subject: "Digest", text_body: "text", html_body: "html", metadata: { digest_item_ids: [needId, chatId] } }] };
      if (sql.includes("suppress_invalid_discovery_digest_mail")) return { rows: [{ suppressed: true }] };
      throw new Error(sql);
    });
    await deliverAuthEmailsTask({}, taskHelpers);
    expect(sendViaMailgun).not.toHaveBeenCalled();
    expect(callsFor("mark_delivery_digest_items_broadcasted")).toHaveLength(0);
    expect(callsFor("mark_mail_outbox_skipped")).toHaveLength(0);
    expect(callsFor("suppress_invalid_discovery_digest_mail")[0][1]).toEqual(["mail"]);
  });

  it("sends and broadcasts a validated digest, with the check immediately preceding the provider", async () => {
    const sequence: string[] = [];
    jest.mocked(sendViaMailgun).mockImplementation(async () => { sequence.push("provider"); return { id: "provider" } as never; });
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_mail_outbox")) return { rows: [{ id: "mail", mail_kind: "notification_digest", recipient_email: "a@example.com" }] };
      if (sql.includes("get_rendered_mail_outbox")) return { rows: [{ subject: "Digest", text_body: "text", html_body: "html", metadata: { digest_item_ids: [chatId] } }] };
      if (sql.includes("suppress_invalid_discovery_digest_mail")) { sequence.push("check"); return { rows: [{ suppressed: false }] }; }
      if (sql.includes("mark_mail_outbox_sent") || sql.includes("mark_delivery_digest_items_broadcasted")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverAuthEmailsTask({}, taskHelpers);
    expect(sequence).toEqual(["check", "provider"]);
    expect(callsFor("mark_delivery_digest_items_broadcasted")[0][1]).toEqual([[chatId], "mail"]);
  });

  it("fails closed when the database check fails, preserving items for a later digest", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_mail_outbox")) return { rows: [{ id: "mail", mail_kind: "notification_digest", recipient_email: "a@example.com" }] };
      if (sql.includes("get_rendered_mail_outbox")) return { rows: [{ subject: "Digest", text_body: "text", html_body: "html", metadata: { digest_item_ids: [chatId] } }] };
      if (sql.includes("suppress_invalid_discovery_digest_mail")) throw new Error("database unavailable");
      if (sql.includes("mark_mail_outbox_failed")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverAuthEmailsTask({}, taskHelpers);
    expect(sendViaMailgun).not.toHaveBeenCalled();
    expect(callsFor("mark_mail_outbox_failed")).toHaveLength(1);
    expect(callsFor("mark_delivery_digest_items_broadcasted")).toHaveLength(0);
  });

  it("retains the existing disabled-mail behavior for a clean digest", async () => {
    jest.mocked(isMailDeliveryEnabled).mockReturnValue(false);
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_mail_outbox")) return { rows: [{ id: "mail", mail_kind: "notification_digest", recipient_email: "a@example.com" }] };
      if (sql.includes("get_rendered_mail_outbox")) return { rows: [{ subject: "Digest", text_body: "text", html_body: "html", metadata: { digest_item_ids: [chatId] } }] };
      if (sql.includes("suppress_invalid_discovery_digest_mail")) return { rows: [{ suppressed: false }] };
      if (sql.includes("mark_mail_outbox_skipped") || sql.includes("mark_delivery_digest_items_broadcasted")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverAuthEmailsTask({}, taskHelpers);
    expect(sendViaMailgun).not.toHaveBeenCalled();
    expect(callsFor("mark_mail_outbox_skipped")).toHaveLength(1);
    expect(callsFor("mark_delivery_digest_items_broadcasted")[0][1]).toEqual([[chatId], "mail"]);
  });

  it("does not run discovery checks for authentication mail", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_mail_outbox")) return { rows: [{ id: "auth", mail_kind: "auth_email_verification", recipient_email: "a@example.com", auth_token: "token" }] };
      if (sql.includes("mark_mail_outbox_sent")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverAuthEmailsTask({}, taskHelpers);
    expect(sendViaMailgun).toHaveBeenCalledTimes(1);
    expect(callsFor("suppress_invalid_discovery_digest_mail")).toHaveLength(0);
  });

  it("leaves digest items pending when the provider fails", async () => {
    jest.mocked(sendViaMailgun).mockRejectedValue(new Error("provider error"));
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_mail_outbox")) return { rows: [{ id: "mail", mail_kind: "notification_digest", recipient_email: "a@example.com" }] };
      if (sql.includes("get_rendered_mail_outbox")) return { rows: [{ subject: "Digest", text_body: "text", html_body: "html", metadata: { digest_item_ids: [chatId] } }] };
      if (sql.includes("suppress_invalid_discovery_digest_mail")) return { rows: [{ suppressed: false }] };
      if (sql.includes("mark_mail_outbox_failed")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverAuthEmailsTask({}, taskHelpers);
    expect(callsFor("mark_mail_outbox_failed")).toHaveLength(1);
    expect(callsFor("mark_delivery_digest_items_broadcasted")).toHaveLength(0);
  });

  it.each(["new_need_added", "new_resource_added"])("rechecks %s push and skips it when invalid", async category => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_push_notification_outbox")) return { rows: [{ id: "push", account_id: "account", event_category: category, title: "title", body: "body", metadata: { expoPushToken: "token" } }] };
      if (sql.includes("discovery_delivery_valid")) return { rows: [{ valid: false }] };
      if (sql.includes("mark_push_notification_outbox_skipped")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverPushNotificationsTask({}, taskHelpers);
    expect(sendLivePushNotification).not.toHaveBeenCalled();
    expect(callsFor("mark_push_notification_outbox_skipped")[0][1][0]).toBe("push");
  });

  it.each(["new_resource_added", "new_chat_message_received"])("delivers valid or unrelated %s push", async category => {
    const sequence: string[] = [];
    jest.mocked(sendLivePushNotification).mockImplementation(async () => { sequence.push("provider"); return { id: "provider" } as never; });
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_push_notification_outbox")) return { rows: [{ id: "push", account_id: "account", event_category: category, title: "title", body: "body", metadata: { expoPushToken: "token" } }] };
      if (sql.includes("discovery_delivery_valid")) { sequence.push("check"); return { rows: [{ valid: true }] }; }
      if (sql.includes("mark_push_notification_outbox_sent")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverPushNotificationsTask({}, taskHelpers);
    expect(sequence).toEqual(category === "new_resource_added" ? ["check", "provider"] : ["provider"]);
    expect(callsFor("mark_push_notification_outbox_sent")).toHaveLength(1);
  });

  it("does not deliver a push when validation errors", async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("claim_pending_push_notification_outbox")) return { rows: [{ id: "push", account_id: "account", event_category: "new_need_added", title: "title", body: "body", metadata: { expoPushToken: "token" } }] };
      if (sql.includes("discovery_delivery_valid")) throw new Error("database unavailable");
      if (sql.includes("mark_push_notification_outbox_failed")) return { rows: [] };
      throw new Error(sql);
    });
    await deliverPushNotificationsTask({}, taskHelpers);
    expect(sendLivePushNotification).not.toHaveBeenCalled();
    expect(callsFor("mark_push_notification_outbox_failed")).toHaveLength(1);
  });
});