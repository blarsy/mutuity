import { randomUUID } from "node:crypto";
import { Client } from "pg";

// The worker scans all overdue needs: never run this against a shared database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDisposable = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
jest.setTimeout(30000);

describeDisposable("listing lifecycle and claim serialization", () => {
  let first: Client;
  let second: Client;
  let owner: string;
  let claimant: string;
  let other: string;
  let need: string;
  let resource: string;
  let pending: Promise<unknown> | undefined;
  let secondPid: number;

  async function identity(client: Client, account: string) {
    await client.query("set local role identified_account");
    await client.query("select set_config('jwt.claims.account_id',$1,true), set_config('jwt.claims.role','identified_account',true)", [account]);
  }

  async function waitForBlock(blocker: Client, blockedPid: number) {
    const pid = (await blocker.query("select pg_backend_pid() as pid")).rows[0].pid;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const { rows } = await blocker.query("select $1 = any(pg_blocking_pids($2)) as blocked", [pid, blockedPid]);
      if (rows[0].blocked) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Expected the other connection to wait for the listing lock");
  }

  beforeEach(async () => {
    first = new Client({ connectionString: databaseUrl });
    second = new Client({ connectionString: databaseUrl });
    await first.connect();
    await second.connect();
    secondPid = (await second.query("select pg_backend_pid() as pid")).rows[0].pid;
    const accounts = await first.query(`insert into app_public.account(external_subject, display_name, activation_verified_at)
      values ($1,'Owner',now()),($2,'Claimant',now()),($3,'Other',now()) returning id`,
    [randomUUID(), randomUUID(), randomUUID()]);
    [owner, claimant, other] = accounts.rows.map(row => row.id);
    need = (await first.query(`insert into app_public.need(creator_account_id,title,location,intensity)
      values($1,'Serialization need','Test','sharing') returning id`, [owner])).rows[0].id;
    resource = (await first.query(`insert into app_public.resource(creator_account_id,title,location,intensity)
      values($1,'Serialization resource','Test','sharing') returning id`, [owner])).rows[0].id;
  });

  afterEach(async () => {
    // Releasing either transaction also releases any pending query on the other.
    await first?.query("rollback").catch(() => undefined);
    if (pending) await pending.catch(() => undefined);
    pending = undefined;
    await second?.query("rollback").catch(() => undefined);
    await Promise.all([first?.end(), second?.end()]);
  });

  it.each([
    ["deactivate", false], ["deactivate", true],
    ["delete account", false], ["delete account", true],
    ["expiry", false], ["expiry", true]
  ] as const)(
    "%s completes before a waiting claim (reopen=%s) can pass its check", async (action, reopen) => {
      await first.query("insert into app_public.need_claim(need_id,claimer_account_id,status,message) values($1,$2,'open','other')", [need, other]);
      if (reopen) await first.query("insert into app_public.need_claim(need_id,claimer_account_id,status,message) values($1,$2,'withdrawn','old')", [need, claimant]);

      // Start before the worker transaction, so its expiry can be after this
      // transaction's now() but before the waiting claim acquires the lock.
      await second.query("begin");
      await identity(second, claimant);
      await first.query("begin");
      if (action === "deactivate") {
        await first.query("update app_public.need set is_active=false where id=$1", [need]);
      } else if (action === "delete account") {
        await identity(first, owner);
        await first.query("select app_public.delete_my_account()");
      } else {
        await first.query("update app_public.need set expires_at=now() where id=$1", [need]);
        const job = await first.query("select * from app_private.expire_overdue_needs_and_claims()");
        expect(job.rows[0]).toMatchObject({ expired_need_count: 1, expired_claim_count: 1 });
      }

      pending = second.query("select (app_public.claim_need($1,$2)).*", [need, "reopen"]);
      // Attach rejection handler immediately, including when a negative control fails.
      const outcome = pending.then(() => null, error => error);
      await waitForBlock(first, secondPid);
      await first.query("commit");
      expect(await outcome).toMatchObject({ message: "Need is no longer active" });
      pending = undefined;
      await second.query("rollback");
      const claims = await first.query("select claimer_account_id,status,message from app_public.need_claim where need_id=$1", [need]);
      expect(claims.rows).toEqual(expect.arrayContaining([
        { claimer_account_id: other, status: action === "expiry" ? "expired" : "declined", message: "other" },
        ...(reopen ? [{ claimer_account_id: claimant, status: "withdrawn", message: "old" }] : [])
      ]));
      expect(claims.rowCount).toBe(reopen ? 2 : 1);
      const notifications = await first.query("select event_type from app_public.need_claim_notification where need_claim_id in (select id from app_public.need_claim where need_id=$1)", [need]);
      expect(notifications.rows.map(row => row.event_type)).not.toContain("claim_created");

    }
  );

  it.each(["deactivate", "delete account", "expiry"] as const)(
    "a claim committed before %s is subsequently closed by that operation", async action => {
      await first.query("begin");
      await identity(first, claimant);
      const claimed = await first.query("select (app_public.claim_need($1,$2)).id as id", [need, "hello"]);
      expect(claimed.rows[0].id).toBeTruthy();
      await second.query("begin");
      if (action === "delete account") await identity(second, owner);
      const sql = action === "delete account" ? "select app_public.delete_my_account()"
        : action === "deactivate" ? "update app_public.need set is_active=false where id=$1"
          : "update app_public.need set expires_at=now()-interval '1 minute' where id=$1";
      pending = second.query(sql, action === "delete account" ? [] : [need]);
      const outcome = pending.then(() => null, error => error);
      await waitForBlock(first, secondPid);
      await first.query("commit");
      expect(await outcome).toBeNull();
      pending = undefined;
      if (action === "expiry") {
        const job = await second.query("select * from app_private.expire_overdue_needs_and_claims()");
        expect(job.rows[0]).toMatchObject({ expired_need_count: 1, expired_claim_count: 1 });
      }
      await second.query("commit");
      const result = await first.query("select status,message from app_public.need_claim where id=$1", [claimed.rows[0].id]);
      expect(result.rows).toEqual([{ status: action === "expiry" ? "expired" : "declined", message: "hello" }]);
    }
  );

  it("locks the creator before the need so account deletion cannot deadlock with a waiting claim", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await identity(first, owner);
    await second.query("begin");
    await identity(second, claimant);
    pending = second.query("select app_public.claim_need($1,'hello')", [need]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock(first, secondPid);
    await first.query("set local lock_timeout='2s'");
    await first.query("select app_public.delete_my_account()");
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Need is no longer active" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select id from app_public.need_claim where need_id=$1", [need])).rows).toEqual([]);
  });

  it("rejects session issuance that was waiting for account deletion to commit", async () => {
    const hash = randomUUID();
    await first.query("begin");
    await identity(first, owner);
    await first.query("select app_public.delete_my_account()");
    await second.query("begin");
    pending = second.query(`select app_private.create_account_session($1,'identified_account',$2,now()+interval '1 day')`, [owner, hash]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock(first, secondPid);
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Account is unavailable" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select * from app_private.find_account_session($1)", [hash])).rows).toEqual([]);
    expect((await first.query("select id from app_private.account_session where session_token_hash=$1", [hash])).rows).toEqual([]);
  });

  it("revokes a session issued before a waiting account deletion commits", async () => {
    const hash = randomUUID();
    await first.query("begin");
    const issued = await first.query(`select app_private.create_account_session($1,'admin',$2,now()+interval '1 day') as id`, [owner, hash]);
    expect(issued.rows[0].id).toBeTruthy();
    const session = await first.query("select role_name from app_private.find_account_session($1)", [hash]);
    expect(session.rows).toEqual([{ role_name: "identified_account" }]);
    await second.query("begin");
    await identity(second, owner);
    pending = second.query("select app_public.delete_my_account()");
    const outcome = pending.then(() => null, error => error);
    await waitForBlock(first, secondPid);
    await first.query("commit");
    expect(await outcome).toBeNull();
    pending = undefined;
    await second.query("commit");
    expect((await first.query("select * from app_private.find_account_session($1)", [hash])).rows).toEqual([]);
    expect((await first.query("select revoked_at is not null as revoked from app_private.account_session where session_token_hash=$1", [hash])).rows).toEqual([{ revoked: true }]);
  });

  it.each(["deactivate", "delete account"] as const)(
    "resource bid already waits for the resource locked by %s", async action => {
      await second.query("begin");
      await identity(second, claimant);
      await first.query("begin");
      if (action === "delete account") {
        await identity(first, owner);
        await first.query("select app_public.delete_my_account()");
      } else {
        await first.query("update app_public.resource set is_active=false where id=$1", [resource]);
      }
      pending = second.query("select app_public.create_resource_bid($1,null,0,24)", [resource]);
      const outcome = pending.then(() => null, error => error);
      await waitForBlock(first, secondPid);
      await first.query("commit");
      expect(await outcome).toMatchObject({ message: "Resource is no longer active" });
      pending = undefined;
      await second.query("rollback");
      expect((await first.query("select id from app_public.resource_bid where resource_id=$1", [resource])).rows).toEqual([]);
    }
  );
});