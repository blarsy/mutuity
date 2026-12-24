import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";

// Commits fixtures and account deletion: never point this at a shared database.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDisposable = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
jest.setTimeout(30000);

describeDisposable("claim withdrawal and account deletion serialization", () => {
  let first: Client;
  let second: Client;
  let owner: string;
  let claimer: string;
  let other: string;
  let need: string;
  let claim: string;
  let secondPid: number;
  let pending: Promise<unknown> | undefined;

  async function identity(client: Client, account: string) {
    await client.query("set local role identified_account");
    await client.query("select set_config('jwt.claims.account_id',$1,true), set_config('jwt.claims.role','identified_account',true)", [account]);
  }

  async function waitForBlock() {
    const firstPid = (await first.query("select pg_backend_pid() as pid")).rows[0].pid;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if ((await first.query("select $1 = any(pg_blocking_pids($2)) as blocked", [firstPid, secondPid])).rows[0].blocked) return;
      await new Promise(resolveDelay => setTimeout(resolveDelay, 10));
    }
    throw new Error("Second connection did not block on the first transaction");
  }

  beforeEach(async () => {
    first = new Client({ connectionString: databaseUrl });
    second = new Client({ connectionString: databaseUrl });
    await Promise.all([first.connect(), second.connect()]);
    secondPid = (await second.query("select pg_backend_pid() as pid")).rows[0].pid;
    const accounts = await first.query(`insert into app_public.account(external_subject,display_name,activation_verified_at)
      values ($1,'Owner',now()),($2,'Claimer',now()),($3,'Other',now()) returning id`, [randomUUID(), randomUUID(), randomUUID()]);
    [owner, claimer, other] = accounts.rows.map(row => row.id);
    need = (await first.query(`insert into app_public.need(creator_account_id,title,location,intensity)
      values($1,'Withdrawal serialization need','Test','sharing') returning id`, [owner])).rows[0].id;
    claim = (await first.query("insert into app_public.need_claim(need_id,claimer_account_id,status) values($1,$2,'open') returning id", [need, claimer])).rows[0].id;
  });

  afterEach(async () => {
    await first?.query("rollback").catch(() => undefined);
    if (pending) await pending.catch(() => undefined);
    pending = undefined;
    await second?.query("rollback").catch(() => undefined);
    await Promise.all([first?.end(), second?.end()]);
  });

  it("negative control: the original claim-first function deadlocks with deletion", async () => {
    const source = readFileSync(resolve(__dirname, "../../../database/migrations/160_claim_lifecycle_notification_payloads.sql"), "utf8");
    const original = source.match(/create or replace function app_public\.cancel_need_claim\(need_claim_id uuid\)[\s\S]*?\n\$\$;/)?.[0];
    if (!original) throw new Error("Original withdrawal function not found");
    await second.query(original.replace("app_public.cancel_need_claim(", "pg_temp.legacy_cancel_need_claim(")
      .replaceAll("cancel_need_claim.need_claim_id", "legacy_cancel_need_claim.need_claim_id"));
    await first.query("begin");
    await first.query("set local deadlock_timeout='100ms'");
    await first.query("set local statement_timeout='5s'");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await second.query("begin");
    await second.query("set local deadlock_timeout='100ms'");
    await second.query("set local statement_timeout='5s'");
    await identity(second, claimer);
    pending = second.query("select pg_temp.legacy_cancel_need_claim($1)", [claim]);
    const withdrawal = pending.then(() => null, error => error);
    await waitForBlock();
    // The old function already owns the claim while its notification waits on owner.
    await first.query("savepoint probe");
    await expect(first.query("select id from app_public.need_claim where id=$1 for update nowait", [claim]))
      .rejects.toMatchObject({ code: "55P03" });
    await first.query("rollback to savepoint probe");
    await identity(first, owner);
    const deletionOutcome = first.query("select app_public.delete_my_account()").then(() => null, error => error);
    const outcomes = await Promise.all([withdrawal, deletionOutcome]);
    pending = undefined;
    expect(outcomes.filter(error => error?.code === "40P01")).toHaveLength(1);
    expect(outcomes.filter(error => error === null)).toHaveLength(1);
  });

  it("deletion first blocks withdrawal before it acquires the need or claim", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await second.query("begin");
    await second.query("set local statement_timeout='5s'");
    await identity(second, claimer);
    pending = second.query("select app_public.cancel_need_claim($1)", [claim]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("select id from app_public.need where id=$1 for update nowait", [need]);
    await first.query("select id from app_public.need_claim where id=$1 for update nowait", [claim]);
    await identity(first, owner);
    await first.query("select app_public.delete_my_account()");
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Need claim is no longer open" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select status from app_public.need_claim where id=$1", [claim])).rows).toEqual([{ status: "declined" }]);
    expect((await first.query("select event_type from app_public.need_claim_notification where need_claim_id=$1 and event_type='claim_withdrawn'", [claim])).rowCount).toBe(0);
  });

  it("withdrawal first completes once, then deletion proceeds without declining it", async () => {
    await first.query("begin");
    await identity(first, claimer);
    expect((await first.query("select (app_public.cancel_need_claim($1)).status as status", [claim])).rows).toEqual([{ status: "withdrawn" }]);
    expect((await first.query("select (app_public.cancel_need_claim($1)).status as status", [claim])).rows).toEqual([{ status: "withdrawn" }]);
    await second.query("begin");
    await second.query("set local statement_timeout='5s'");
    await identity(second, owner);
    pending = second.query("select app_public.delete_my_account()");
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("commit");
    expect(await outcome).toBeNull();
    pending = undefined;
    await second.query("commit");
    expect((await first.query("select status from app_public.need_claim where id=$1", [claim])).rows).toEqual([{ status: "withdrawn" }]);
    const notifications = await first.query("select recipient_account_id,payload from app_public.need_claim_notification where need_claim_id=$1 and event_type='claim_withdrawn'", [claim]);
    expect(notifications.rows).toEqual([{ recipient_account_id: owner, payload: expect.objectContaining({ needId: need, needName: "Withdrawal serialization need", claimerAccountId: claimer }) }]);
  });

  it("takes the need before the claim when deactivation already owns the need", async () => {
    await first.query("begin");
    await first.query("select id from app_public.need where id=$1 for update", [need]);
    await second.query("begin");
    await second.query("set local statement_timeout='5s'");
    await identity(second, claimer);
    pending = second.query("select app_public.cancel_need_claim($1)", [claim]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("select id from app_public.need_claim where id=$1 for update nowait", [claim]);
    await first.query("update app_public.need set is_active=false where id=$1", [need]);
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Need claim is no longer open" });
    pending = undefined;
  });

  it("rejects unauthorized and missing claims without waiting on locked rows", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await first.query("select id from app_public.need where id=$1 for update", [need]);
    await first.query("select id from app_public.need_claim where id=$1 for update", [claim]);
    for (const [actor, id, message] of [
      [other, claim, "Only the claimer can cancel this claim"],
      [owner, claim, "Only the claimer can cancel this claim"],
      [other, randomUUID(), "Need claim not found"]
    ]) {
      await second.query("begin");
      await second.query("set local lock_timeout='300ms'");
      await identity(second, actor);
      await expect(second.query("select app_public.cancel_need_claim($1)", [id])).rejects.toMatchObject({ message });
      await second.query("rollback");
    }
  });

  it("rechecks creator and claimer after waiting for the account lock", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await second.query("begin");
    await identity(second, claimer);
    pending = second.query("select app_public.cancel_need_claim($1)", [claim]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("update app_public.need_claim set claimer_account_id=$2 where id=$1", [claim, other]);
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Only the claimer can cancel this claim" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select status from app_public.need_claim where id=$1", [claim])).rows).toEqual([{ status: "open" }]);
  });

  it("does not proceed under a stale creator lock", async () => {
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await second.query("begin");
    await identity(second, claimer);
    pending = second.query("select app_public.cancel_need_claim($1)", [claim]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    await first.query("update app_public.need set creator_account_id=$2 where id=$1", [need, other]);
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: "Need claim is no longer open" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select status from app_public.need_claim where id=$1", [claim])).rows).toEqual([{ status: "open" }]);
  });

  it.each(["deleted", "moved"] as const)("rejects a claim %s while waiting for the creator", async action => {
    const otherNeed = (await first.query(`insert into app_public.need(creator_account_id,title,location,intensity)
      values($1,'Other need','Test','sharing') returning id`, [other])).rows[0].id;
    await first.query("begin");
    await first.query("select id from app_public.account where id=$1 for update", [owner]);
    await second.query("begin");
    await identity(second, claimer);
    pending = second.query("select app_public.cancel_need_claim($1)", [claim]);
    const outcome = pending.then(() => null, error => error);
    await waitForBlock();
    if (action === "deleted") {
      await first.query("delete from app_public.need_claim where id=$1", [claim]);
    } else {
      await first.query("update app_public.need_claim set need_id=$2 where id=$1", [claim, otherNeed]);
    }
    await first.query("commit");
    expect(await outcome).toMatchObject({ message: action === "deleted" ? "Need claim not found" : "Need claim is no longer open" });
    pending = undefined;
    await second.query("rollback");
    expect((await first.query("select event_type from app_public.need_claim_notification where need_claim_id=$1", [claim])).rows).toEqual([]);
  });

  it("serializes a reopening claim before withdrawal", async () => {
    await first.query("begin");
    await identity(first, claimer);
    await first.query("select app_public.claim_need($1,'new message')", [need]);
    await second.query("begin");
    await identity(second, claimer);
    pending = second.query("select (app_public.cancel_need_claim($1)).status as status", [claim]);
    const outcome = pending.then(result => result as { rows: Array<{ status: string }> });
    await waitForBlock();
    await first.query("commit");
    expect((await outcome).rows).toEqual([{ status: "withdrawn" }]);
    pending = undefined;
    await second.query("commit");
    expect((await first.query("select status,message from app_public.need_claim where id=$1", [claim])).rows).toEqual([{ status: "withdrawn", message: "new message" }]);
  });
});