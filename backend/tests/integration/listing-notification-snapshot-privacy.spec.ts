import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { graphql, type GraphQLSchema } from "graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";

// Set TEST_DATABASE_URL to an explicitly disposable owner database migrated
// through 188 and TEST_LIFECYCLE_DISPOSABLE=1. Workers scan all overdue rows;
// fixtures, role changes and migration replay are transactionally rolled back.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
jest.setTimeout(60000);

const inbox = `query Inbox {
  allNeedClaimNotifications { nodes { id payload } }
  allResourceBidNotifications { nodes { id payload } }
  countUnreadNotifications
}`;
const individual = `query Individual($need: UUID!, $resource: UUID!) {
  needClaimNotificationById(id: $need) { id payload }
  resourceBidNotificationById(id: $resource) { id payload }
}`;
const markNeed = `mutation Mark($id: UUID!) {
  markNeedClaimNotificationRead(input: { notificationId: $id }) {
    needClaimNotification { id payload readAt }
  }
}`;
const markResource = `mutation Mark($id: UUID!) {
  markResourceBidNotificationRead(input: { notificationId: $id }) {
    resourceBidNotification { id payload readAt }
  }
}`;

describeDatabase("deleted listing notification snapshots", () => {
  let pool: Pool;
  let client: PoolClient;
  let schema: GraphQLSchema;
  let owner: string, recipient: string, admin: string, outsider: string;
  let need: string, resource: string, claim: string, bid: string;
  const payload = { needName: "private need", resourceName: "private resource", image: "https://example.test/secret.jpg", nested: { title: "private" } };

  async function id(sql: string, values: unknown[] = []) {
    return (await client.query<{ id: string }>(sql, values)).rows[0].id;
  }
  async function identity(account: string, role = "identified_account") {
    await client.query("reset role");
    await client.query(`set local role ${role}`);
    await client.query("select set_config('jwt.claims.account_id', $1, true), set_config('jwt.claims.role', $2, true)", [account, role]);
  }
  async function execute(source: string, variableValues: Record<string, unknown> = {}) {
    return graphql({ schema, source, variableValues, contextValue: { pgClient: client } });
  }
  async function ok(source: string, variables: Record<string, unknown> = {}) {
    const result = await execute(source, variables);
    expect(result.errors?.map(error => error.message)).toBeUndefined();
    return result.data as Record<string, any>;
  }
  async function snapshots(account: string) {
    await client.query("reset role");
    const needNotification = await id(`insert into app_public.need_claim_notification
      (recipient_account_id, need_claim_id, event_type, payload) values ($1,$2,'test_snapshot',$3) returning id`,
    [account, claim, payload]);
    const resourceNotification = await id(`insert into app_public.resource_bid_notification
      (recipient_account_id, resource_bid_id, event_type, payload) values ($1,$2,'test_snapshot',$3) returning id`,
    [account, bid, payload]);
    return { need: needNotification, resource: resourceNotification };
  }
  async function deactivate() {
    await client.query("reset role");
    await client.query("update app_public.need set is_active=false where id=$1", [need]);
    await client.query("update app_public.resource set is_active=false where id=$1", [resource]);
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl });
    client = await pool.connect();
    schema = await createPostGraphileSchema(client, ["app_public"], {
      ignoreRBAC: false, ignoreIndexes: false, dynamicJson: true, setofFunctionsContainNulls: false
    });
  });
  afterAll(async () => { client?.release(); await pool?.end(); });
  beforeEach(async () => {
    await client.query("begin");
    const accounts: string[] = [];
    for (const role of ["identified_account", "identified_account", "admin", "identified_account"]) {
      accounts.push(await id(`insert into app_public.account(external_subject,display_name,activation_verified_at,role_name)
        values ($1,'Snapshot fixture',now(),$2) returning id`, [`snapshot-${randomUUID()}@example.com`, role]));
    }
    [owner, recipient, admin, outsider] = accounts;
    need = await id(`insert into app_public.need(creator_account_id,title,location,intensity)
      values ($1,'private need','Test','sharing') returning id`, [owner]);
    resource = await id(`insert into app_public.resource(creator_account_id,title,location,intensity)
      values ($1,'private resource','Test','sharing') returning id`, [owner]);
    claim = await id(`insert into app_public.need_claim(need_id,claimer_account_id,status)
      values ($1,$2,'withdrawn') returning id`, [need, recipient]);
    bid = await id(`insert into app_public.resource_bid(resource_id,bidder_account_id,status)
      values ($1,$2,'withdrawn') returning id`, [resource, recipient]);
  });
  afterEach(async () => { await client.query("rollback"); });

  it("hides whole existing and future snapshots through lists, node lookups, direct SQL and row-returning mutations", async () => {
    const old = await snapshots(recipient);
    await identity(recipient);
    expect(await ok(individual, old)).toMatchObject({
      needClaimNotificationById: { id: old.need, payload }, resourceBidNotificationById: { id: old.resource, payload }
    });
    await deactivate();
    const future = await snapshots(recipient);
    await identity(recipient);
    expect(await ok(individual, old)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
    expect(await ok(individual, future)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
    const data = await ok(inbox);
    expect(data.allNeedClaimNotifications.nodes).toEqual([]);
    expect(data.allResourceBidNotifications.nodes).toEqual([]);
    expect(data.countUnreadNotifications).toBe(0);
    for (const [table, notification] of [["need_claim_notification", old.need], ["resource_bid_notification", old.resource]]) {
      expect((await client.query(`select payload from app_public.${table} where id=$1`, [notification])).rows).toEqual([]);
      expect((await client.query(`update app_public.${table} set read_at=now() where id=$1 returning payload`, [notification])).rows).toEqual([]);
    }
    for (const [operation, notification] of [[markNeed, old.need], [markResource, old.resource]]) {
      await client.query("savepoint denied");
      const result = await execute(operation, { id: notification });
      expect(result.errors?.map(error => error.message)).toEqual([expect.stringMatching(/notification not found/i)]);
      await client.query("rollback to savepoint denied");
    }
  });

  it("preserves creator and admin access only to their own notifications", async () => {
    const theirs = await snapshots(recipient);
    const ownerRows = await snapshots(owner);
    const adminRows = await snapshots(admin);
    await deactivate();
    for (const [account, role, rows] of [[owner, "identified_account", ownerRows], [admin, "admin", adminRows]] as const) {
      await identity(account, role);
      expect(await ok(individual, rows)).toMatchObject({
        needClaimNotificationById: { payload }, resourceBidNotificationById: { payload }
      });
      expect(await ok(individual, theirs)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
      expect(await ok(markNeed, { id: rows.need })).toMatchObject({ markNeedClaimNotificationRead: { needClaimNotification: { payload } } });
      expect(await ok(markResource, { id: rows.resource })).toMatchObject({ markResourceBidNotificationRead: { resourceBidNotification: { payload } } });
    }
    await identity(outsider);
    expect(await ok(individual, ownerRows)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
  });

  it("keeps global count and mark-all aligned with visible notifications, leaving hidden rows unread", async () => {
    const hidden = await snapshots(recipient);
    await deactivate();
    const activeNeed = await id(`insert into app_public.need(creator_account_id,title,location,intensity)
      values ($1,'active need','Test','sharing') returning id`, [owner]);
    const activeResource = await id(`insert into app_public.resource(creator_account_id,title,location,intensity)
      values ($1,'active resource','Test','sharing') returning id`, [owner]);
    claim = await id("insert into app_public.need_claim(need_id,claimer_account_id,status) values($1,$2,'withdrawn') returning id", [activeNeed, recipient]);
    bid = await id("insert into app_public.resource_bid(resource_id,bidder_account_id,status) values($1,$2,'withdrawn') returning id", [activeResource, recipient]);
    const visible = await snapshots(recipient);
    await client.query("insert into app_public.account_notification(recipient_account_id,event_type) values ($1,'test_snapshot')", [recipient]);
    await identity(recipient);
    expect((await ok(inbox)).countUnreadNotifications).toBe(3);
    expect(await ok("mutation { markAllNotificationsRead(input: {}) { integer } }"))
      .toEqual({ markAllNotificationsRead: { integer: 3 } });
    expect((await ok(inbox)).countUnreadNotifications).toBe(0);
    expect(await ok("mutation { markAllNotificationsRead(input: {}) { integer } }"))
      .toEqual({ markAllNotificationsRead: { integer: 0 } });
    await client.query("reset role");
    expect((await client.query("select read_at from app_public.need_claim_notification where id=$1", [hidden.need])).rows[0].read_at).toBeNull();
    expect((await client.query("select read_at from app_public.resource_bid_notification where id=$1", [hidden.resource])).rows[0].read_at).toBeNull();
    expect((await client.query("select read_at from app_public.need_claim_notification where id=$1", [visible.need])).rows[0].read_at).not.toBeNull();
    expect((await client.query("select read_at from app_public.resource_bid_notification where id=$1", [visible.resource])).rows[0].read_at).not.toBeNull();
  });

  it("also hides snapshots for an anonymized creator and restores visibility if an undeleted listing is reactivated", async () => {
    const rows = await snapshots(recipient);
    await client.query("update app_public.account set external_subject=$2 where id=$1", [owner, `deleted-${randomUUID()}`]);
    await identity(recipient);
    expect(await ok(individual, rows)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
    await client.query("reset role");
    await client.query("update app_public.account set external_subject=$2 where id=$1", [owner, `restored-${randomUUID()}@example.com`]);
    await deactivate();
    await client.query("reset role");
    await client.query("update app_public.need set is_active=true where id=$1", [need]);
    await client.query("update app_public.resource set is_active=true where id=$1", [resource]);
    await identity(recipient);
    expect(await ok(individual, rows)).toMatchObject({
      needClaimNotificationById: { payload }, resourceBidNotificationById: { payload }
    });
  });

  it("does not treat an active expired listing as deleted", async () => {
    const rows = await snapshots(recipient);
    await client.query("update app_public.need set expires_at=now()-interval '1 hour' where id=$1", [need]);
    await client.query("update app_public.resource set expires_at=now()-interval '1 hour' where id=$1", [resource]);
    await identity(recipient);
    expect(await ok(individual, rows)).toMatchObject({
      needClaimNotificationById: { payload }, resourceBidNotificationById: { payload }
    });
  });

  it("rejects raw updates that repoint visible notifications to deleted listings", async () => {
    const hiddenClaim = claim, hiddenBid = bid;
    await deactivate();
    const activeNeed = await id(`insert into app_public.need(creator_account_id,title,location,intensity)
      values ($1,'active need','Test','sharing') returning id`, [owner]);
    const activeResource = await id(`insert into app_public.resource(creator_account_id,title,location,intensity)
      values ($1,'active resource','Test','sharing') returning id`, [owner]);
    claim = await id("insert into app_public.need_claim(need_id,claimer_account_id,status) values($1,$2,'withdrawn') returning id", [activeNeed, recipient]);
    bid = await id("insert into app_public.resource_bid(resource_id,bidder_account_id,status) values($1,$2,'withdrawn') returning id", [activeResource, recipient]);
    const visible = await snapshots(recipient);
    await identity(recipient);
    // Verify that the application role can update its own visible rows; a
    // permission-denied error must not masquerade as an RLS WITH CHECK test.
    expect((await client.query("update app_public.need_claim_notification set need_claim_id=$2 where id=$1 returning id", [visible.need, claim])).rowCount).toBe(1);
    expect((await client.query("update app_public.resource_bid_notification set resource_bid_id=$2 where id=$1 returning id", [visible.resource, bid])).rowCount).toBe(1);
    for (const [table, column, rowId, target] of [
      ["need_claim_notification", "need_claim_id", visible.need, hiddenClaim],
      ["resource_bid_notification", "resource_bid_id", visible.resource, hiddenBid]
    ]) {
      await client.query("savepoint repoint");
      await expect(client.query(`update app_public.${table} set ${column}=$2 where id=$1 returning payload`, [rowId, target]))
        .rejects.toThrow(/row-level security/i);
      await client.query("rollback to savepoint repoint");
    }
    expect(await ok(individual, visible)).toMatchObject({
      needClaimNotificationById: { payload }, resourceBidNotificationById: { payload }
    });
  });

  it("protects notifications already stored before migration 188, without rewriting payloads or read state", async () => {
    // Reconstruct the pre-188 policies inside this rollback-only transaction.
    for (const [table, suffix] of [["need_claim_notification", "need_claim"], ["resource_bid_notification", "resource_bid"]]) {
      await client.query(`drop policy ${suffix}_notification_listing_visible on app_public.${table}`);
      await client.query(`drop policy ${suffix}_notification_listing_update on app_public.${table}`);
    }
    await client.query("drop policy account_notification_listing_visible on app_public.account_notification; drop policy account_notification_listing_update on app_public.account_notification");
    const old = await snapshots(recipient);
    const accountRow = await id(`insert into app_public.account_notification(recipient_account_id,event_type,payload)
      values ($1,'campaign_listing_pending',jsonb_build_object('listingKind','resource','listingId',$2::text,'listingName','private resource')) returning id`, [recipient, resource]);
    await client.query("update app_public.need_claim_notification set read_at=now()-interval '1 day' where id=$1", [old.need]);
    await deactivate();
    await identity(recipient);
    expect(await ok(individual, old)).toMatchObject({
      needClaimNotificationById: { payload }, resourceBidNotificationById: { payload }
    });
    expect(await ok(`query($id:UUID!){ accountNotificationById(id:$id){ id } }`, { id: accountRow }))
      .toMatchObject({ accountNotificationById: { id: accountRow } });
    await client.query("reset role");
    const migration = readFileSync(path.resolve(__dirname, "../../../database/migrations/188_listing_notification_snapshot_privacy.sql"), "utf8")
      .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
    await client.query(migration);
    await identity(recipient);
    expect(await ok(individual, old)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
    expect(await ok(`query($id:UUID!){ accountNotificationById(id:$id){ id } }`, { id: accountRow }))
      .toEqual({ accountNotificationById: null });
    await client.query("reset role");
    expect((await client.query("select payload, read_at is not null as was_read from app_public.need_claim_notification where id=$1", [old.need])).rows[0])
      .toEqual({ payload, was_read: true });
    expect((await client.query("select payload, read_at is null as was_unread from app_public.resource_bid_notification where id=$1", [old.resource])).rows[0])
      .toEqual({ payload, was_unread: true });
    expect((await client.query("select payload->>'listingName' as name, read_at from app_public.account_notification where id=$1", [accountRow])).rows[0])
      .toEqual({ name: "private resource", read_at: null });
  });

  it("keeps actual expiry notifications and creator summary, then hides nonowner snapshots after deactivation", async () => {
    await client.query("update app_public.need_claim set status='open' where id=$1", [claim]);
    await client.query("update app_public.resource_bid set status='open' where id=$1", [bid]);
    await client.query("update app_public.need set expires_at=now()-interval '1 hour' where id=$1", [need]);
    await client.query("update app_public.resource set expires_at=now()-interval '1 hour' where id=$1", [resource]);
    await client.query("select * from app_private.expire_overdue_needs_and_claims()");
    await client.query("select * from app_private.process_resource_bid_notifications(now())");
    const actual = await client.query(`select id, recipient_account_id, event_type, payload from app_public.need_claim_notification where need_claim_id=$1
      union all select id, recipient_account_id, event_type, payload from app_public.resource_bid_notification where resource_bid_id=$2`, [claim, bid]);
    expect(actual.rows.map(row => row.event_type).sort()).toEqual(["claim_expired", "need_expired_claims_declined", "resource_bid_expired"]);
    const summary = actual.rows.find(row => row.event_type === "need_expired_claims_declined");
    expect(summary).toMatchObject({ recipient_account_id: owner, payload: { needName: "private need", declinedCount: 1 } });
    await identity(recipient);
    expect((await ok(inbox)).countUnreadNotifications).toBe(2);
    await deactivate();
    await identity(recipient);
    expect((await ok(inbox)).countUnreadNotifications).toBe(0);
    await identity(owner);
    expect((await ok(inbox)).allNeedClaimNotifications.nodes).toEqual([expect.objectContaining({ id: summary.id, payload: summary.payload })]);
  });

  it("hides actual claim-decline and later bid-cancellation notifications after account deletion", async () => {
    await client.query("update app_public.need_claim set status='open' where id=$1", [claim]);
    await client.query("update app_public.resource_bid set status='open' where id=$1", [bid]);
    const old = await snapshots(recipient);
    await identity(owner);
    expect(await ok("mutation { deleteMyAccount(input: {}) { boolean } }")).toEqual({ deleteMyAccount: { boolean: true } });
    await client.query("reset role");
    await client.query("select * from app_private.process_resource_bid_notifications(now())");
    const stored = await client.query(`select event_type from app_public.need_claim_notification where need_claim_id=$1
      union all select event_type from app_public.resource_bid_notification where resource_bid_id=$2`, [claim, bid]);
    expect(stored.rows.map(row => row.event_type).sort()).toEqual(["claim_need_deactivated", "resource_bid_cancelled", "test_snapshot", "test_snapshot"]);
    await identity(recipient);
    expect(await ok(individual, old)).toEqual({ needClaimNotificationById: null, resourceBidNotificationById: null });
    const result = await ok(inbox);
    expect(result.allNeedClaimNotifications.nodes).toEqual([]);
    expect(result.allResourceBidNotifications.nodes).toEqual([]);
    expect(result.countUnreadNotifications).toBe(0);
    expect(await ok("mutation { markAllNotificationsRead(input: {}) { integer } }")).toEqual({ markAllNotificationsRead: { integer: 0 } });
  });

  it("keeps migration function definitions identical to their canonical sources", () => {
    const root = path.resolve(__dirname, "../../../database");
    const migration = readFileSync(path.join(root, "migrations/188_listing_notification_snapshot_privacy.sql"), "utf8");
    const sources: Record<string, string> = {
      "app_private.need_claim_notification_visible": "notification/listing_notification_visibility.sql",
      "app_private.resource_bid_notification_visible": "notification/listing_notification_visibility.sql",
      "app_private.account_notification_visible": "notification/listing_notification_visibility.sql",
      "app_public.mark_account_notification_read": "notification/mark_account_notification_read.sql",
      "app_public.mark_need_claim_notification_read": "notification/mark_need_claim_notification_read.sql",
      "app_public.mark_resource_bid_notification_read": "notification/mark_resource_bid_notification_read.sql",
      "app_public.mark_all_notifications_read": "notification/mark_all_notifications_read.sql",
      "app_public.count_unread_notifications": "notification/realtime.sql"
    };
    for (const [name, file] of Object.entries(sources)) {
      const source = readFileSync(path.join(root, "functions", file), "utf8");
      const pattern = new RegExp(`create or replace function ${name.replace(".", "\\.")}\\s*\\([\\s\\S]*?\\$\\$;`, "i");
      const canonical = source.match(pattern)?.[0];
      expect(canonical).toBeDefined();
      expect(migration.match(pattern)?.[0]).toBe(canonical);
    }
  });

  it("protects real need and resource campaign submission snapshots through all account notification APIs", async () => {
    const campaign = await id(`insert into app_public.campaign(creator_account_id,title,theme,rewards_multiplier,airdrop_amount,start_at,airdrop_at,end_at,moderation_status)
      values($1,'Campaign','test',5,3000,now()-interval '1 day',now(),now()+interval '1 day','approved') returning id`, [recipient]);
    await identity(owner);
    await client.query("select app_public.link_campaign_resource($1,$2)", [campaign, resource]);
    await client.query("select app_public.link_campaign_need($1,$2)", [campaign, need]);
    await identity(recipient);
    const query = `query { allAccountNotifications { totalCount nodes { id eventType payload } } countUnreadNotifications }`;
    const before = await ok(query);
    expect(before.allAccountNotifications.totalCount).toBe(2);
    expect(before.allAccountNotifications.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ eventType: "campaign_listing_pending", payload: expect.objectContaining({ listingKind: "resource", listingId: resource, listingName: "private resource" }) }),
      expect.objectContaining({ eventType: "campaign_listing_pending", payload: expect.objectContaining({ listingKind: "need", listingId: need, listingName: "private need" }) })
    ]));
    const hiddenIds: string[] = before.allAccountNotifications.nodes.map((row: { id: string }) => row.id);
    await client.query("reset role");
    await client.query("update app_public.need set expires_at=now()-interval '1 hour' where id=$1", [need]);
    await client.query("update app_public.resource set expires_at=now()-interval '1 hour' where id=$1", [resource]);
    await identity(recipient);
    expect((await ok(query)).countUnreadNotifications).toBe(2);
    await deactivate();
    hiddenIds.push(await id(`insert into app_public.account_notification(recipient_account_id,event_type,payload)
      values ($1,'campaign_listing_pending',$2) returning id`, [recipient, { listingKind: "need", listingId: need, listingName: "private need" }]));
    const unrelated = await id(`insert into app_public.account_notification(recipient_account_id,event_type,payload)
      values ($1,'token_gift_received', $2) returning id`, [recipient, { listingId: resource, listingName: "unrelated payload", listingKind: "resource" }]);
    await identity(recipient);
    const result = await ok(query);
    expect(result.allAccountNotifications).toMatchObject({ totalCount: 1, nodes: [{ id: unrelated, eventType: "token_gift_received" }] });
    expect(result.countUnreadNotifications).toBe(1);
    for (const notification of hiddenIds) {
      expect(await ok(`query($id:UUID!){ accountNotificationById(id:$id){ id payload } }`, { id: notification })).toEqual({ accountNotificationById: null });
      expect((await client.query("select payload from app_public.account_notification where id=$1", [notification])).rows).toEqual([]);
      expect((await client.query("update app_public.account_notification set read_at=now() where id=$1 returning payload", [notification])).rows).toEqual([]);
      await client.query("savepoint denied_account");
      const denied = await execute(`mutation($id:UUID!){ markAccountNotificationRead(input:{notificationId:$id}) { accountNotification { id payload } } }`, { id: notification });
      expect(denied.errors?.map(error => error.message)).toEqual([expect.stringMatching(/notification not found/i)]);
      await client.query("rollback to savepoint denied_account");
    }
    expect(await ok("mutation { markAllNotificationsRead(input: {}) { integer } }")).toEqual({ markAllNotificationsRead: { integer: 1 } });
    expect((await ok(query)).countUnreadNotifications).toBe(0);
    await client.query("reset role");
    expect((await client.query("select count(*)::int as n from app_public.account_notification where id=any($1::uuid[]) and read_at is null", [hiddenIds])).rows[0].n).toBe(3);
    await client.query("update app_public.need set is_active=true where id=$1", [need]);
    await client.query("update app_public.resource set is_active=true where id=$1", [resource]);
    await identity(recipient);
    expect((await ok(query)).countUnreadNotifications).toBe(3);
    expect(await ok(`mutation($id:UUID!){ markAccountNotificationRead(input:{notificationId:$id}) { accountNotification { id payload readAt } } }`, { id: hiddenIds[0] }))
      .toMatchObject({ markAccountNotificationRead: { accountNotification: { id: hiddenIds[0], readAt: expect.anything() } } });
  });

  it("fails closed on malformed or missing recognized references without hiding unrelated notifications", async () => {
    const malformed: unknown[] = [null, [], "text", {}, { listingKind: "need", listingId: null },
      { listingKind: "need", listingId: 123 }, { listingKind: ["need"], listingId: need },
      { listingKind: "other", listingId: need }, { listingKind: "need", listingId: "not-a-uuid" },
      { listingKind: "resource", listingId: randomUUID() }, { listingKind: "need", listingId: resource }];
    for (const value of malformed) {
      await client.query("insert into app_public.account_notification(recipient_account_id,event_type,payload) values($1,'campaign_listing_pending',$2::jsonb)", [recipient, JSON.stringify(value)]);
    }
    for (const [event, value] of [
      ["need_claim_received", { needId: {} }], ["resource_bid_received", { resourceId: "broken" }],
      ["chat_message_received", { conversationKind: "need", contextId: false }]
    ] as const) await client.query("insert into app_public.account_notification(recipient_account_id,event_type,payload) values($1,$2,$3)", [recipient, event, value]);
    const unrelated = await id("insert into app_public.account_notification(recipient_account_id,event_type,payload) values($1,'welcome_profile_reward',$2) returning id", [recipient, { listingKind: "need", listingId: "not-a-uuid" }]);
    await client.query("update app_public.need set is_active=false where id=$1", [need]);
    await identity(recipient);
    expect(await ok(`query { allAccountNotifications { totalCount nodes { id } } countUnreadNotifications }`)).toEqual({
      allAccountNotifications: { totalCount: 1, nodes: [{ id: unrelated }] }, countUnreadNotifications: 1
    });
    // WITH CHECK must prevent repointing a visible row at a hidden listing.
    await client.query("savepoint invalid_repoint");
    await expect(client.query("update app_public.account_notification set event_type='campaign_listing_pending',payload=$2 where id=$1 returning payload", [unrelated, { listingKind: "need", listingId: "invalid" }])).rejects.toThrow(/row-level security/i);
    await client.query("rollback to savepoint invalid_repoint");
    await client.query("savepoint deleted_repoint");
    await expect(client.query("update app_public.account_notification set event_type='campaign_listing_pending',payload=$2 where id=$1 returning payload", [unrelated, { listingKind: "need", listingId: need }])).rejects.toThrow(/row-level security/i);
    await client.query("rollback to savepoint deleted_repoint");
    expect(await ok("mutation { markAllNotificationsRead(input:{}) { integer } }")).toEqual({ markAllNotificationsRead: { integer: 1 } });
  });

  it("enforces historical formats and retains listing-owner and recipient-admin access without cross-recipient access", async () => {
    const ids: string[] = [];
    for (const [event, value] of [
      ["campaign_listing_accepted", { listingKind: "need", listingId: need, listingName: "private need" }],
      ["campaign_listing_rejected", { listingKind: "resource", listingId: resource, listingName: "private resource" }],
      ["need_claim_received", { needId: need, needName: "private need" }],
      ["resource_bid_received", { resourceId: resource, resourceName: "private resource" }],
      ["chat_message_received", { conversationKind: "need", contextId: need }],
      ["chat_message_received", { conversationKind: "resource", contextId: resource }]
    ] as const) ids.push(await id("insert into app_public.account_notification(recipient_account_id,event_type,payload) values($1,$2,$3) returning id", [recipient, event, value]));
    const ownerId = await id("insert into app_public.account_notification(recipient_account_id,event_type,payload) values($1,'campaign_listing_accepted',$2) returning id", [owner, { listingKind: "need", listingId: need }]);
    const adminId = await id("insert into app_public.account_notification(recipient_account_id,event_type,payload) values($1,'campaign_listing_pending',$2) returning id", [admin, { listingKind: "resource", listingId: resource }]);
    await identity(recipient);
    expect((await ok("query { countUnreadNotifications }")).countUnreadNotifications).toBe(6);
    await deactivate();
    await identity(recipient);
    expect((await ok("query { countUnreadNotifications }")).countUnreadNotifications).toBe(0);
    for (const [account, role, own, other] of [[owner, "identified_account", ownerId, adminId], [admin, "admin", adminId, ownerId]] as const) {
      await identity(account, role);
      expect(await ok(`query($own:UUID!,$other:UUID!){ own:accountNotificationById(id:$own){ id } other:accountNotificationById(id:$other){ id } }`, { own, other }))
        .toEqual({ own: { id: own }, other: null });
      expect(await ok(`mutation($id:UUID!){ markAccountNotificationRead(input:{notificationId:$id}){ accountNotification { id } } }`, { id: own }))
        .toEqual({ markAccountNotificationRead: { accountNotification: { id: own } } });
      await client.query("savepoint other_recipient");
      const denied = await execute(`mutation($id:UUID!){ markAccountNotificationRead(input:{notificationId:$id}){ accountNotification { id payload } } }`, { id: other });
      expect(denied.errors?.map(error => error.message)).toEqual([expect.stringMatching(/notification not found/i)]);
      await client.query("rollback to savepoint other_recipient");
    }
    await client.query("reset role");
    await client.query("update app_public.need set is_active=true where id=$1", [need]);
    await client.query("update app_public.resource set is_active=true where id=$1", [resource]);
    await client.query("update app_public.account set external_subject=$2 where id=$1", [owner, `deleted-${randomUUID()}`]);
    await identity(recipient);
    expect((await ok("query { countUnreadNotifications }")).countUnreadNotifications).toBe(0);
  });
});