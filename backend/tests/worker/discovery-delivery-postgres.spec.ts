import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { issueNotificationDigestsTask } from "../../src/worker/tasks/issue-notification-digests";
import { deliverAuthEmailsTask } from "../../src/worker/tasks/deliver-auth-emails";
import { deliverPushNotificationsTask } from "../../src/worker/tasks/deliver-push-notifications";
import { sendViaMailgun } from "../../src/mailing/index";
import { sendLivePushNotification } from "../../src/push/index";

jest.mock("../../src/mailing/index", () => ({
  isMailDeliveryEnabled: () => true, sendViaMailgun: jest.fn()
}));
jest.mock("../../src/push/index", () => ({
  isPushDeliveryEnabled: () => true, sendLivePushNotification: jest.fn()
}));
jest.mock("../../src/logging/operationalLogger", () => ({
  logWorkerInfo: jest.fn(), logWorkerError: jest.fn()
}));

// The digest worker scans all accounts, so never fall back to a development DB.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDisposable = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
const helpers = {} as never;
const due = () => new Date(Date.now() + 2 * 86400000).toISOString();

describeDisposable("discovery worker flows against disposable PostgreSQL", () => {
  let db: Client;
  let owner: string;
  let recipient: string;
  let need: string;
  let resource: string;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    db = new Client({ connectionString: databaseUrl });
    await db.connect();
  });
  afterAll(async () => {
    await db?.end();
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
  });
  beforeEach(async () => {
    jest.mocked(sendViaMailgun).mockReset().mockResolvedValue({ id: "mail-provider" } as never);
    jest.mocked(sendLivePushNotification).mockReset().mockResolvedValue({ id: "push-provider" } as never);
    owner = randomUUID(); recipient = randomUUID(); need = randomUUID(); resource = randomUUID();
    await db.query(`insert into app_public.account(id, external_subject, display_name, activation_verified_at, preferred_language)
            values ($1::uuid, 'discovery-owner-' || $1::uuid::text, 'Owner', now(), 'en'),
              ($2::uuid, 'discovery-recipient-' || $2::uuid::text, 'Recipient', now(), 'en')`, [owner, recipient]);
    await db.query(`insert into app_private.account_credential(account_id, login_identifier, password_hash, role_name, is_active, email_verified_at)
      values ($1::uuid, $1::uuid::text || '@example.com', 'test-hash', 'identified_account', true, now())`, [recipient]);
    await db.query(`insert into app_public.need(id, creator_account_id, title, intensity, is_active, image_urls)
      values ($1, $2, 'Need to suppress', 'sharing', true, '{}')`, [need, owner]);
    await db.query(`insert into app_public.resource(id, creator_account_id, title, intensity, is_active, image_urls)
      values ($1, $2, 'Resource retained', 'sharing', true, '{}')`, [resource, owner]);
    await db.query(`insert into app_public.account_delivery_preference(account_id, event_category, delivery_strategy, summary_frequency_days)
      select $1, category, 'email_summary', 1 from unnest(array['new_need_added','new_resource_added','new_chat_message_received']) category`, [recipient]);
  });

  async function queueItem(category: string, title: string, data: object) {
    const result = await db.query<{ id: string }>(
      "select app_private.queue_delivery_digest_item($1, $2, $3) as id",
      [recipient, category, { title, body: title, data }]
    );
    return result.rows[0].id;
  }
  async function mail() {
    return (await db.query<{ id: string; status: string; text_body: string; html_body: string; metadata: { digest_item_ids: string[] } }>(
      "select id, status, text_body, html_body, metadata from app_private.mail_outbox where account_id = $1 and mail_kind = 'notification_digest' order by created_at desc, id desc limit 1", [recipient]
    )).rows[0];
  }
  async function pending(ids: string[]) {
    const result = await db.query<{ id: string; broadcasted: boolean; broadcast_mail_id: string | null }>(
      "select id, broadcasted_at is not null as broadcasted, broadcast_mail_id from app_private.delivery_digest_item where id = any($1::uuid[])", [ids]
    );
    return Object.fromEntries(result.rows.map(row => [row.id, row]));
  }

  it("filters a deleted discovery item during generation and actually sends the remaining mixed digest", async () => {
    const bad = await queueItem("new_need_added", "Deleted need", { need_id: need });
    const good = await queueItem("new_resource_added", "Resource retained", { resource_id: resource });
    const chat = await queueItem("new_chat_message_received", "Chat retained", {});
    await db.query("update app_public.need set is_active = false where id = $1", [need]);
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const queued = await mail();
    expect(queued.metadata.digest_item_ids).toEqual(expect.arrayContaining([good, chat]));
    expect(queued.metadata.digest_item_ids).not.toContain(bad);
    expect(queued.text_body).not.toContain("Deleted need");
    await deliverAuthEmailsTask({ mailId: queued.id }, helpers);
    expect(sendViaMailgun).toHaveBeenCalledTimes(1);
    expect(jest.mocked(sendViaMailgun).mock.calls[0][0].text).toContain("Resource retained");
    expect(jest.mocked(sendViaMailgun).mock.calls[0][0].text).toContain("Chat retained");
    expect((await mail()).status).toBe("sent");
    const state = await pending([bad, good, chat]);
    expect(state[bad]).toMatchObject({ broadcasted: true, broadcast_mail_id: null });
    expect(state[good]).toMatchObject({ broadcasted: true, broadcast_mail_id: queued.id });
    expect(state[chat]).toMatchObject({ broadcasted: true, broadcast_mail_id: queued.id });
  });

  it("renders current listing image and creator links without mutating the event snapshot", async () => {
    await db.query(
      "update app_public.need set title = $2, image_urls = $3 where id = $1",
      [need, "Fresh apples", ["https://images.example.com/apples.jpg"]]
    );
    const itemId = await queueItem("new_need_added", "Legacy event title", { need_id: need });
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);

    const queued = await mail();
    expect(queued.metadata.digest_item_ids).toContain(itemId);
    expect(queued.text_body).toContain("Fresh apples");
    expect(queued.text_body).toContain("By Owner");
    expect(queued.text_body).toContain(`http://localhost:3000/app/needs/${need}`);
    expect(queued.text_body).toContain(`http://localhost:3000/app/accounts/${owner}`);
    expect(queued.html_body).toContain(`href="http://localhost:3000/app/needs/${need}"`);
    expect(queued.html_body).toContain(`href="http://localhost:3000/app/accounts/${owner}"`);
    expect(queued.html_body).toContain("src=\"https://images.example.com/apples.jpg\"");

    const stored = await db.query<{ payload: { title: string; data: { need_id: string } } }>(
      "select payload from app_private.delivery_digest_item where id = $1",
      [itemId]
    );
    expect(stored.rows[0]?.payload).toEqual({
      title: "Legacy event title",
      body: "Legacy event title",
      data: { need_id: need }
    });
  });

  it("suppresses a stale rendered digest and sends every valid item on the next tick", async () => {
    const bad = await queueItem("new_need_added", "Deleted need", { need_id: need });
    const good = await queueItem("new_resource_added", "Resource retained", { resource_id: resource });
    const chat = await queueItem("new_chat_message_received", "Chat retained", {});
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const first = await mail();
    expect(first.metadata.digest_item_ids).toEqual(expect.arrayContaining([bad, good, chat]));
    await db.query("update app_public.need set is_active = false where id = $1", [need]);
    await deliverAuthEmailsTask({ mailId: first.id }, helpers);
    expect(sendViaMailgun).not.toHaveBeenCalled();
    expect((await mail()).status).toBe("skipped");
    let state = await pending([bad, good, chat]);
    expect(state[bad]).toMatchObject({ broadcasted: true, broadcast_mail_id: null });
    expect(state[good].broadcasted).toBe(false);
    expect(state[chat].broadcasted).toBe(false);
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const second = await mail();
    expect(second.id).not.toBe(first.id);
    expect(second.metadata.digest_item_ids.sort()).toEqual([good, chat].sort());
    await deliverAuthEmailsTask({ mailId: second.id }, helpers);
    expect(sendViaMailgun).toHaveBeenCalledTimes(1);
    const sent = jest.mocked(sendViaMailgun).mock.calls[0][0].text;
    expect(sent).toContain("Resource retained");
    expect(sent).toContain("Chat retained");
    expect(sent).not.toContain("Deleted need");
    state = await pending([bad, good, chat]);
    expect(state[good]).toMatchObject({ broadcasted: true, broadcast_mail_id: second.id });
    expect(state[chat]).toMatchObject({ broadcasted: true, broadcast_mail_id: second.id });
  });

  it("fails closed on malformed digest metadata and regenerates valid items", async () => {
    const good = await queueItem("new_resource_added", "Resource retained", { resource_id: resource });
    const chat = await queueItem("new_chat_message_received", "Chat retained", {});
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const first = await mail();
    await db.query("update app_private.mail_outbox set metadata = '{}'::jsonb where id = $1", [first.id]);
    await deliverAuthEmailsTask({ mailId: first.id }, helpers);
    expect(sendViaMailgun).not.toHaveBeenCalled();
    expect((await mail()).status).toBe("skipped");
    const state = await pending([good, chat]);
    expect(state[good].broadcasted).toBe(false);
    expect(state[chat].broadcasted).toBe(false);
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const second = await mail();
    expect(second.metadata.digest_item_ids.sort()).toEqual([good, chat].sort());
    await deliverAuthEmailsTask({ mailId: second.id }, helpers);
    expect(sendViaMailgun).toHaveBeenCalledTimes(1);
    expect((await pending([good, chat]))[chat]).toMatchObject({ broadcasted: true, broadcast_mail_id: second.id });
  });

  it("preserves pending digest items after a real worker provider failure", async () => {
    const chat = await queueItem("new_chat_message_received", "Chat retained", {});
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const first = await mail();
    jest.mocked(sendViaMailgun).mockRejectedValueOnce(new Error("provider unavailable"));
    await deliverAuthEmailsTask({ mailId: first.id }, helpers);
    expect((await mail()).status).toBe("failed");
    expect((await pending([chat]))[chat].broadcasted).toBe(false);
    await issueNotificationDigestsTask({ nowIso: due() }, helpers);
    const second = await mail();
    expect(second.id).not.toBe(first.id);
    await deliverAuthEmailsTask({ mailId: second.id }, helpers);
    expect((await pending([chat]))[chat]).toMatchObject({ broadcasted: true, broadcast_mail_id: second.id });
  });

  it("checks real queued push metadata and preserves unrelated delivery", async () => {
    async function queuePush(category: string, metadata: object) {
      return (await db.query<{ id: string }>(
        "select app_private.queue_push_notification_outbox($1, $2, 'Title', 'Body', $3) as id",
        [recipient, category, { expoPushToken: 'ExponentPushToken[test]', ...metadata }]
      )).rows[0].id;
    }
    const deleted = await queuePush("new_need_added", { need_id: need });
    const malformed = await queuePush("new_resource_added", { resource_id: "not-a-uuid" });
    const valid = await queuePush("new_resource_added", { resource_id: resource });
    const chat = await queuePush("new_chat_message_received", {});
    await db.query("update app_public.need set is_active = false where id = $1", [need]);
    for (const id of [deleted, malformed, valid, chat]) await deliverPushNotificationsTask({ notificationId: id }, helpers);
    expect(sendLivePushNotification).toHaveBeenCalledTimes(2);
    const result = await db.query<{ id: string; status: string }>(
      "select id, status from app_private.push_notification_outbox where id = any($1::uuid[])", [[deleted, malformed, valid, chat]]
    );
    const statuses = Object.fromEntries(result.rows.map(row => [row.id, row.status]));
    expect(statuses).toEqual({ [deleted]: "skipped", [malformed]: "skipped", [valid]: "sent", [chat]: "sent" });
  });

  it("suppresses push for an expired listing and a deleted creator", async () => {
    const result = await db.query<{ id: string }>(
      `select app_private.queue_push_notification_outbox($1, 'new_resource_added', 'Title', 'Body', $2) as id
       union all
       select app_private.queue_push_notification_outbox($1, 'new_need_added', 'Title', 'Body', $3) as id`,
      [recipient, { expoPushToken: "token", resource_id: resource }, { expoPushToken: "token", need_id: need }]
    );
    await db.query("update app_public.resource set expires_at = now() - interval '1 minute' where id = $1", [resource]);
    await deliverPushNotificationsTask({ notificationId: result.rows[0].id }, helpers);
    await db.query("update app_public.account set external_subject = 'deleted-' || id::text where id = $1", [owner]);
    await deliverPushNotificationsTask({ notificationId: result.rows[1].id }, helpers);
    expect(sendLivePushNotification).not.toHaveBeenCalled();
    const rows = await db.query<{ status: string }>(
      "select status from app_private.push_notification_outbox where id = any($1::uuid[])", [result.rows.map(row => row.id)]
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.every(row => row.status === "skipped")).toBe(true);
  });
});