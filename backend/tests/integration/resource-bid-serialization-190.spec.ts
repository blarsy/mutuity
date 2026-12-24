import { randomUUID } from "node:crypto";
import { Client } from "pg";

// The worker scans all bids. Only run with an explicitly disposable database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDisposable = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
jest.setTimeout(30000);

describeDisposable("resource bid lifecycle serialization", () => {
  let first: Client;
  let second: Client;
  let probe: Client;
  let owner: string;
  let bidder: string;
  let resource: string;
  let secondPid: number;
  let pending: Promise<unknown> | undefined;

  async function identity(client: Client, account: string) {
    await client.query("set local role identified_account");
    await client.query("select set_config('jwt.claims.account_id',$1,true), set_config('jwt.claims.role','identified_account',true)", [account]);
  }

  async function waitForBlock() {
    const pid = (await first.query("select pg_backend_pid() as pid")).rows[0].pid;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if ((await first.query("select $1 = any(pg_blocking_pids($2)) as blocked", [pid, secondPid])).rows[0].blocked) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Expected the bid to wait on the first transaction");
  }

  beforeEach(async () => {
    first = new Client({ connectionString: databaseUrl });
    second = new Client({ connectionString: databaseUrl });
    probe = new Client({ connectionString: databaseUrl });
    await Promise.all([first.connect(), second.connect(), probe.connect()]);
    secondPid = (await second.query("select pg_backend_pid() as pid")).rows[0].pid;
    const accounts = await first.query(`insert into app_public.account(external_subject,display_name,activation_verified_at)
      values ($1,'Owner',now()),($2,'Bidder',now()) returning id`, [randomUUID(), randomUUID()]);
    [owner, bidder] = accounts.rows.map(row => row.id);
    resource = (await first.query(`insert into app_public.resource(creator_account_id,title,location,intensity)
      values($1,'Bid serialization resource','Test','sharing') returning id`, [owner])).rows[0].id;
  });

  afterEach(async () => {
    await first?.query("rollback").catch(() => undefined);
    if (pending) await pending.catch(() => undefined);
    pending = undefined;
    await second?.query("rollback").catch(() => undefined);
    await probe?.query("rollback").catch(() => undefined);
    await Promise.all([first?.end(), second?.end(), probe?.end()]);
  });

  it("locks the creator before the resource, avoiding a deletion deadlock", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await identity(first, owner);
    await second.query("begin");
    await identity(second, bidder);
    pending = second.query("select app_public.create_resource_bid($1,'hello',10,24)", [resource]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();

    // The blocked bid must not already hold the resource row. Otherwise the
    // account deletion (account -> resource) would deadlock with it.
    await probe.query("begin");
    await probe.query("set local lock_timeout='250ms'");
    await probe.query("select id from app_public.resource where id=$1 for update", [resource]);
    await probe.query("rollback");
    await first.query("set local lock_timeout='2s'");
    await first.query("select app_public.delete_my_account()");
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Resource is no longer active" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select id from app_public.resource_bid where resource_id=$1", [resource])).rows).toEqual([]);
  });

  it.each([false, true])("rechecks wall-clock expiry after waiting (reopen=%s)", async reopen => {
    if (reopen) await first.query("insert into app_public.resource_bid(resource_id,bidder_account_id,status,message) values($1,$2,'withdrawn','old')", [resource, bidder]);
    await second.query("begin");
    await identity(second, bidder);
    await first.query("begin");
    // second's transaction timestamp predates this deadline; wall clock does not.
    await first.query("update app_public.resource set expires_at=clock_timestamp() where id=$1", [resource]);
    pending = second.query("select app_public.create_resource_bid($1,'late',10,24)", [resource]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Resource has expired" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select status,message from app_public.resource_bid where resource_id=$1", [resource])).rows)
      .toEqual(reopen ? [{ status: "withdrawn", message: "old" }] : []);
    expect((await first.query("select id from app_public.resource_bid_notification where resource_bid_id in (select id from app_public.resource_bid where resource_id=$1)", [resource])).rows).toEqual([]);
    expect((await first.query("select id from app_public.token_movement where payload->>'resourceId'=$1", [resource])).rows).toEqual([]);
  });

  it("rejects a bid if the resource changes owner while the creator lock is awaited", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await second.query("begin");
    await identity(second, bidder);
    pending = second.query("select app_public.create_resource_bid($1,'hello',10,24)", [resource]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("update app_public.resource set creator_account_id=$2 where id=$1", [resource, bidder]);
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Resource is no longer active" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select id from app_public.resource_bid where resource_id=$1", [resource])).rows).toEqual([]);
  });

  it("sets the bid validity from the time the resource lock is acquired", async () => {
    await second.query("begin");
    await identity(second, bidder);
    await first.query("begin");
    await first.query("select id from app_public.resource where id=$1 for update", [resource]);
    pending = second.query("select (app_public.create_resource_bid($1,'hello',10,24)).id as id", [resource]);
    const outcome = pending.then(result => result as { rows: Array<{ id: string }> });
    await waitForBlock();
    const releaseTime = (await first.query("select clock_timestamp() as released_at")).rows[0].released_at as Date;
    await first.query("commit");
    const bid = (await outcome).rows[0].id;
    pending = undefined;
    const validUntil = (await second.query("select valid_until from app_public.resource_bid where id=$1", [bid])).rows[0].valid_until as Date;
    expect(validUntil.getTime()).toBeGreaterThanOrEqual(releaseTime.getTime() + 24 * 60 * 60 * 1000);
    await second.query("rollback");
  });

  it.each(["deactivate", "delete account"] as const)("closes and refunds a bid committed before %s when the worker runs", async action => {
    await first.query("begin");
    await identity(first, bidder);
    const bid = (await first.query("select (app_public.create_resource_bid($1,'hello',10,24)).id as id", [resource])).rows[0].id;
    await second.query("begin");
    if (action === "delete account") await identity(second, owner);
    pending = second.query(action === "deactivate" ? "update app_public.resource set is_active=false where id=$1" : "select app_public.delete_my_account()", action === "deactivate" ? [resource] : []);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("commit");
    expect(await outcome).toBeNull();
    pending = undefined;
    await second.query("commit");
    await first.query("select * from app_private.process_resource_bid_notifications()");
    await first.query("select * from app_private.process_resource_bid_notifications()");
    expect((await first.query("select status from app_public.resource_bid where id=$1", [bid])).rows).toEqual([{ status: "withdrawn" }]);
    expect((await first.query("select event_type,amount_delta from app_public.token_movement where reference_id=$1 order by amount_delta", [bid])).rows)
      .toEqual([{ event_type: "resource_bid_reserved", amount_delta: -10 }, { event_type: "resource_bid_refunded", amount_delta: 10 }]);
    expect((await first.query("select event_type from app_public.resource_bid_notification where resource_bid_id=$1 and event_type='resource_bid_cancelled'", [bid])).rowCount).toBe(1);
  });
});