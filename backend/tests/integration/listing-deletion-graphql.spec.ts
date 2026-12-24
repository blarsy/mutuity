import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { graphql, type ExecutionResult, type GraphQLSchema } from "graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";

// Requires an explicitly selected disposable owner DB migrated through 190.
// Fixtures and mutations are rolled back per test except the explicitly
// cleaned-up committed fixtures used for the two-connection race.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
const accountPage = readFileSync(path.resolve(__dirname,
  "../../../frontend/src/pages/accounts/[accountId].tsx"), "utf8")
  .match(/const PUBLIC_ACCOUNT_DETAIL_SSR_QUERY = \/\* GraphQL \*\/ `([\s\S]*?)`;/)?.[1];
if (!accountPage) throw new Error("Public account page query not found");

const details = `query Details($need: UUID!, $resource: UUID!) {
  needById(id: $need) { id title description isActive }
  resourceById(id: $resource) { id title description isActive }
  needState: publicListingState(pKind: "need", pId: $need)
  resourceState: publicListingState(pKind: "resource", pId: $resource)
}`;
const states = `query States($need: UUID!, $resource: UUID!) {
  needState: publicListingState(pKind: "need", pId: $need)
  resourceState: publicListingState(pKind: "resource", pId: $resource)
}`;
const deleteAccount = `mutation { deleteMyAccount(input: {}) { boolean } }`;
const deactivate = `mutation Deactivate($need: UUID!, $resource: UUID!) {
  updateNeedById(input: { id: $need, needPatch: { isActive: false } }) { need { id isActive } }
  updateResourceById(input: { id: $resource, resourcePatch: { isActive: false } }) { resource { id isActive } }
}`;
const claimNeed = `mutation Claim($id: UUID!) {
  claimNeed(input: { needId: $id, message: "Attempt after expiry" }) { needClaim { id } }
}`;

type Role = "anonymous" | "identified_account" | "admin";
jest.setTimeout(60000);

describeDatabase("listing lifecycle through PostGraphile (rollback isolated)", () => {
  let pool: Pool;
  let client: PoolClient;
  let schema: GraphQLSchema;
  let owner: string;
  let recipient: string;
  let newcomer: string;
  let administrator: string;
  let need: string;
  let resource: string;

  async function id(sql: string, values: unknown[] = []) {
    return (await client.query<{ id: string }>(sql, values)).rows[0].id;
  }
  async function identity(role: Role, account = "") {
    await client.query("reset role");
    await client.query(`set local role ${role}`);
    await client.query("select set_config('jwt.claims.role',$1,true), set_config('jwt.claims.account_id',$2,true)",
      [role, account]);
    const current = await client.query("select current_user as role, app_private.current_account_id() as account");
    expect(current.rows[0]).toEqual({ role, account: account || null });
  }
  async function execute(source: string, variables: Record<string, unknown> = {}): Promise<ExecutionResult> {
    return graphql({ schema, source, variableValues: variables, contextValue: { pgClient: client } });
  }
  async function ok(source: string, variables: Record<string, unknown> = {}) {
    const result = await execute(source, variables);
    expect(result.errors?.map(error => error.message)).toBeUndefined();
    return result.data as Record<string, any>;
  }
  async function asOwnerConnection() { await client.query("reset role"); }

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
    for (const role of ["identified_account", "identified_account", "identified_account", "admin"]) {
      accounts.push(await id(`insert into app_public.account
        (external_subject, display_name, bio, location, activation_verified_at, role_name)
        values($1,'Lifecycle owner','Private profile','Test',now(),$2) returning id`,
      [`lifecycle-${randomUUID()}@example.com`, role]));
    }
    [owner, recipient, newcomer, administrator] = accounts;
    need = await id(`insert into app_public.need(creator_account_id,title,description,location,intensity)
      values($1,'Need detail','Need description','Test','sharing') returning id`, [owner]);
    resource = await id(`insert into app_public.resource(creator_account_id,title,description,location,intensity)
      values($1,'Resource detail','Resource description','Test','sharing') returning id`, [owner]);
    await client.query("insert into app_public.need_claim(need_id,claimer_account_id,message) values($1,$2,'Recipient claim')", [need, recipient]);
    await client.query("insert into app_public.resource_bid(resource_id,bidder_account_id) values($1,$2)", [resource, recipient]);
  });
  afterEach(async () => { await client.query("rollback"); });

  it("hides inactive raw listings from anonymous and actual claim/bid recipients while exposing their states", async () => {
    // Positive control: the same public objects are visible before deactivation.
    await identity("anonymous");
    const active = await ok(details, { need, resource });
    expect(active).toMatchObject({ needById: { id: need }, resourceById: { id: resource },
      needState: "ACTIVE", resourceState: "ACTIVE" });
    await identity("identified_account", owner);
    expect(await ok(deactivate, { need, resource })).toMatchObject({
      updateNeedById: { need: { id: need, isActive: false } },
      updateResourceById: { resource: { id: resource, isActive: false } }
    });
    for (const [role, account] of [["anonymous", ""], ["identified_account", recipient]] as const) {
      await identity(role, account);
      expect(await ok(details, { need, resource })).toEqual({
        needById: null, resourceById: null, needState: "DELETED", resourceState: "DELETED"
      });
    }
    for (const [role, account] of [["identified_account", owner], ["admin", administrator]] as const) {
      await identity(role, account);
      expect(await ok(details, { need, resource })).toMatchObject({
        needById: { id: need, title: "Need detail", description: "Need description", isActive: false },
        resourceById: { id: resource, title: "Resource detail", description: "Resource description", isActive: false },
        needState: "DELETED", resourceState: "DELETED"
      });
    }
  });

  it("deletes an account through GraphQL, deactivates both listings and hides its public page", async () => {
    await identity("anonymous");
    // A client must not keep the earlier detail when its final state changes.
    const before = await ok(details, { need, resource });
    expect(before).toMatchObject({ needById: { id: need }, resourceById: { id: resource },
      needState: "ACTIVE", resourceState: "ACTIVE" });
    expect(await ok(accountPage!, { accountId: owner })).toMatchObject({
      publicAccountState: "ACTIVE", accountById: { id: owner, bio: "Private profile" },
      allNeeds: { nodes: [{ id: need }] }, allResources: { nodes: [{ id: resource }] }
    });
    await identity("identified_account", owner);
    expect(await ok(deleteAccount)).toEqual({ deleteMyAccount: { boolean: true } });
    await asOwnerConnection();
    const stored = await client.query(`select
      (select is_active from app_public.need where id=$1) as need_active,
      (select is_active from app_public.resource where id=$2) as resource_active`, [need, resource]);
    expect(stored.rows).toEqual([{ need_active: false, resource_active: false }]);
    for (const [role, account] of [["anonymous", ""], ["identified_account", recipient], ["identified_account", owner]] as const) {
      await identity(role, account);
      expect(await ok(accountPage!, { accountId: owner })).toEqual({
        publicAccountState: "DELETED", accountById: null,
        allNeeds: { nodes: [] }, allResources: { nodes: [] }
      });
      expect(await ok(details, { need, resource })).toEqual({
        needById: null, resourceById: null, needState: "UNAVAILABLE", resourceState: "UNAVAILABLE"
      });
      expect(await ok(states, { need, resource })).toEqual({ needState: "UNAVAILABLE", resourceState: "UNAVAILABLE" });
      expect(await ok(states, { need: randomUUID(), resource: randomUUID() })).toEqual({
        needState: "UNAVAILABLE", resourceState: "UNAVAILABLE"
      });
    }
    // Admin RLS intentionally permits the anonymized record and inactive listings;
    // the public SSR route runs anonymously and stops at the DELETED state.
    await identity("admin", administrator);
    expect(await ok(accountPage!, { accountId: owner })).toMatchObject({
      publicAccountState: "DELETED", accountById: { id: owner, displayName: "Deleted account", bio: null },
      allNeeds: { nodes: [] }, allResources: { nodes: [] }
    });
    expect(await ok(details, { need, resource })).toMatchObject({
      needById: { id: need, isActive: false }, resourceById: { id: resource, isActive: false },
      needState: "UNAVAILABLE", resourceState: "UNAVAILABLE"
    });
  });

  it("excludes expired active needs and resources before public profile pagination", async () => {
    const profileOwner = await id(`insert into app_public.account
      (external_subject, display_name, activation_verified_at)
      values ($1,'Pagination owner',now()) returning id`, [`profile-pagination-${randomUUID()}@example.com`]);
    const eligibleNeeds: string[] = [];
    const eligibleResources: string[] = [];
    for (let index = 1; index <= 6; index++) {
      const suffix = String(index).padStart(12, "0");
      const needId = `10000000-0000-4000-8000-${suffix}`;
      const resourceId = `20000000-0000-4000-8000-${suffix}`;
      eligibleNeeds.push(needId);
      eligibleResources.push(resourceId);
      for (const [table, listingId] of [["need", needId], ["resource", resourceId]]) {
        await client.query(`insert into app_public.${table}
          (id, creator_account_id, title, intensity, expires_at)
          values ($1,$2,'Eligible listing','sharing',case when $3::int % 2 = 0 then now()+interval '1 day' else null end)`,
        [listingId, profileOwner, index]);
      }
    }
    const expiredNeed = "f0000000-0000-4000-8000-000000000001";
    const expiredResource = "f0000000-0000-4000-8000-000000000002";
    for (const [table, listingId] of [["need", expiredNeed], ["resource", expiredResource]]) {
      await client.query(`insert into app_public.${table} (id,creator_account_id,title,intensity)
        values ($1,$2,'Soon expired','sharing')`, [listingId, profileOwner]);
    }

    await identity("anonymous");
    const before = await ok(accountPage!, { accountId: profileOwner });
    expect(before.allNeeds.nodes.map((node: { id: string }) => node.id)).toContain(expiredNeed);
    expect(before.allResources.nodes.map((node: { id: string }) => node.id)).toContain(expiredResource);

    await asOwnerConnection();
    await client.query("update app_public.need set expires_at=now()-interval '1 minute' where id=$1", [expiredNeed]);
    await client.query("update app_public.resource set expires_at=now()-interval '1 minute' where id=$1", [expiredResource]);
    const stored = await client.query(`select
      (select is_active from app_public.need where id=$1) as need_active,
      (select is_active from app_public.resource where id=$2) as resource_active`, [expiredNeed, expiredResource]);
    expect(stored.rows).toEqual([{ need_active: true, resource_active: true }]);

    const lastPage = `query ProfileLastPage($accountId: UUID!) {
      needs: activeProfileNeeds(pAccountId: $accountId, first: 5, offset: 5) { totalCount nodes { id } }
      resources: activeProfileResources(pAccountId: $accountId, first: 5, offset: 5) { totalCount nodes { id } }
    }`;
    for (const [role, account] of [["anonymous", ""], ["identified_account", profileOwner], ["admin", administrator]] as const) {
      await identity(role, account);
      const page = await ok(accountPage!, { accountId: profileOwner });
      expect(page).toMatchObject({ publicAccountState: "ACTIVE", accountById: { id: profileOwner } });
      const needIds = page.allNeeds.nodes.map((node: { id: string }) => node.id);
      const resourceIds = page.allResources.nodes.map((node: { id: string }) => node.id);
      expect(needIds).toHaveLength(5);
      expect(resourceIds).toHaveLength(5);
      expect(needIds).not.toContain(expiredNeed);
      expect(resourceIds).not.toContain(expiredResource);
      const rest = await ok(lastPage, { accountId: profileOwner });
      expect(rest.needs.totalCount).toBe(6);
      expect(rest.resources.totalCount).toBe(6);
      expect(rest.needs.nodes).toHaveLength(1);
      expect(rest.resources.nodes).toHaveLength(1);
      expect([...needIds, rest.needs.nodes[0].id].sort()).toEqual([...eligibleNeeds].sort());
      expect([...resourceIds, rest.resources.nodes[0].id].sort()).toEqual([...eligibleResources].sort());
    }
  });

  it("keeps an expired need publicly readable after the job but rejects a new claim", async () => {
    await client.query("update app_public.need set expires_at=now()-interval '1 hour' where id=$1", [need]);
    const job = await client.query("select * from app_private.expire_overdue_needs_and_claims()");
    expect(job.rows[0].expired_need_count).toBeGreaterThanOrEqual(1);
    expect(job.rows[0].expired_claim_count).toBeGreaterThanOrEqual(1);
    const stored = await client.query(`select n.is_active, n.expiry_processed_at is not null as processed, c.status
      from app_public.need n join app_public.need_claim c on c.need_id=n.id where n.id=$1`, [need]);
    expect(stored.rows).toEqual([{ is_active: true, processed: true, status: "expired" }]);
    for (const [role, account] of [["anonymous", ""], ["identified_account", recipient], ["identified_account", owner], ["admin", administrator]] as const) {
      await identity(role, account);
      expect(await ok(details, { need, resource })).toMatchObject({
        needById: { id: need, title: "Need detail", isActive: true }, needState: "ACTIVE"
      });
    }
    await identity("identified_account", newcomer);
    await client.query("savepoint claim_attempt");
    const rejected = await execute(claimNeed, { id: need });
    expect(rejected.errors?.map(error => error.message)).toContain("Need is no longer active");
    expect(rejected.data?.claimNeed).toBeNull();
    await client.query("rollback to savepoint claim_attempt");
    await asOwnerConnection();
    const newClaims = await client.query("select id from app_public.need_claim where need_id=$1 and claimer_account_id=$2", [need, newcomer]);
    expect(newClaims.rows).toEqual([]);
  });

  it("returns owner-aware states for unverified listings without exposing them to others", async () => {
    await client.query("update app_public.account set activation_verified_at=null where id=$1", [owner]);
    // An unverified owner also retains access when the resource is expired.
    await client.query("update app_public.resource set expires_at=now()-interval '1 minute' where id=$1", [resource]);
    for (const [role, account] of [["anonymous", ""], ["identified_account", recipient]] as const) {
      await identity(role, account);
      expect(await ok(details, { need, resource })).toEqual({
        needById: null, resourceById: null, needState: "UNAVAILABLE", resourceState: "UNAVAILABLE"
      });
    }
    await identity("identified_account", owner);
    expect(await ok(details, { need, resource })).toMatchObject({
      needById: { id: need }, resourceById: { id: resource },
      needState: "ACTIVE", resourceState: "ACTIVE"
    });
    await ok(deactivate, { need, resource });
    expect(await ok(details, { need, resource })).toMatchObject({
      needById: { id: need, isActive: false }, resourceById: { id: resource, isActive: false },
      needState: "DELETED", resourceState: "DELETED"
    });
    for (const [role, account] of [["anonymous", ""], ["identified_account", recipient]] as const) {
      await identity(role, account);
      expect(await ok(details, { need, resource })).toEqual({
        needById: null, resourceById: null, needState: "UNAVAILABLE", resourceState: "UNAVAILABLE"
      });
    }
    await identity("admin", administrator);
    expect(await ok(details, { need, resource })).toMatchObject({
      needById: { id: need, isActive: false }, resourceById: { id: resource, isActive: false },
      needState: "UNAVAILABLE", resourceState: "UNAVAILABLE"
    });
  });

  it("returns the exact public state for missing accounts, missing listings and invalid kinds", async () => {
    await identity("anonymous");
    const result = await ok(`query Missing($account: UUID!, $listing: UUID!, $existing: UUID!) {
      account: publicAccountState(pId: $account)
      need: publicListingState(pKind: "need", pId: $listing)
      resource: publicListingState(pKind: "resource", pId: $listing)
      invalid: publicListingState(pKind: "invalid", pId: $listing)
      invalidExisting: publicListingState(pKind: "invalid", pId: $existing)
    }`, { account: randomUUID(), listing: randomUUID(), existing: need });
    expect(result).toEqual({
      account: null, need: "UNAVAILABLE", resource: "UNAVAILABLE", invalid: "UNAVAILABLE", invalidExisting: "UNAVAILABLE"
    });
    expect(await ok(accountPage!, { accountId: randomUUID() })).toEqual({
      publicAccountState: null, accountById: null, allNeeds: { nodes: [] }, allResources: { nodes: [] }
    });
  });

  it("hides expired active resources publicly but retains owner access and inactive state", async () => {
    await client.query("update app_public.resource set expires_at=now()-interval '1 minute' where id=$1", [resource]);
    for (const [role, account] of [["anonymous", ""], ["identified_account", recipient]] as const) {
      await identity(role, account);
      expect(await ok(details, { need, resource })).toMatchObject({
        needById: { id: need }, resourceById: null, needState: "ACTIVE", resourceState: "UNAVAILABLE"
      });
    }
    await identity("identified_account", owner);
    expect(await ok(details, { need, resource })).toMatchObject({
      resourceById: { id: resource }, resourceState: "ACTIVE"
    });
    await identity("admin", administrator);
    expect(await ok(details, { need, resource })).toMatchObject({
      resourceById: { id: resource }, resourceState: "UNAVAILABLE"
    });
    await identity("identified_account", owner);
    await ok(deactivate, { need, resource });
    expect(await ok(details, { need, resource })).toMatchObject({
      resourceById: { id: resource, isActive: false }, resourceState: "DELETED"
    });
    await identity("anonymous");
    expect(await ok(details, { need, resource })).toMatchObject({ resourceById: null, resourceState: "DELETED" });
    await identity("admin", administrator);
    expect(await ok(details, { need, resource })).toMatchObject({
      resourceById: { id: resource, isActive: false }, resourceState: "DELETED"
    });
  });

  it("detects a deletion committed by another connection after a public detail request", async () => {
    const observer = await pool.connect();
    const writer = await pool.connect();
    let raceOwner: string | undefined;
    let raceNeed: string | undefined;
    let raceResource: string | undefined;
    try {
      await writer.query("begin");
      raceOwner = (await writer.query(`insert into app_public.account
        (external_subject, display_name, activation_verified_at)
        values ($1, 'Race owner', now()) returning id`, [`race-${randomUUID()}@example.com`])).rows[0].id;
      raceNeed = (await writer.query(`insert into app_public.need (creator_account_id, title, intensity)
        values ($1, 'Race need', 'sharing') returning id`, [raceOwner])).rows[0].id;
      raceResource = (await writer.query(`insert into app_public.resource (creator_account_id, title, intensity)
        values ($1, 'Race resource', 'sharing') returning id`, [raceOwner])).rows[0].id;
      await writer.query("commit");

      await observer.query("begin isolation level read committed");
      await observer.query("set local role anonymous");
      await observer.query("select set_config('jwt.claims.role','anonymous',true), set_config('jwt.claims.account_id','',true)");
      const variables = { need: raceNeed, resource: raceResource };
      const first = await graphql({ schema, source: details, variableValues: variables, contextValue: { pgClient: observer } });
      expect(first.errors).toBeUndefined();
      expect(first.data).toMatchObject({ needById: { id: raceNeed }, resourceById: { id: raceResource },
        needState: "ACTIVE", resourceState: "ACTIVE" });

      await writer.query("begin");
      await writer.query("set local role identified_account");
      await writer.query("select set_config('jwt.claims.role','identified_account',true), set_config('jwt.claims.account_id',$1,true)", [raceOwner]);
      const deletion = await graphql({ schema, source: deleteAccount, contextValue: { pgClient: writer } });
      expect(deletion.errors).toBeUndefined();
      expect(deletion.data).toEqual({ deleteMyAccount: { boolean: true } });
      await writer.query("commit");

      const final = await graphql({ schema, source: details, variableValues: variables, contextValue: { pgClient: observer } });
      expect(final.errors).toBeUndefined();
      expect(final.data).toEqual({ needById: null, resourceById: null, needState: "UNAVAILABLE", resourceState: "UNAVAILABLE" });
      const finalState = await graphql({ schema, source: states, variableValues: variables, contextValue: { pgClient: observer } });
      expect(finalState.errors).toBeUndefined();
      expect(finalState.data).toEqual({ needState: "UNAVAILABLE", resourceState: "UNAVAILABLE" });
    } finally {
      await observer.query("rollback");
      await writer.query("rollback");
      // These fixtures must be committed to be visible to both connections.
      // Remove only this test's rows, including the need's audit trail.
      if (raceOwner) {
        await writer.query("begin");
        await writer.query("delete from app_public.need where id=$1", [raceNeed]);
        await writer.query("delete from app_public.resource where id=$1", [raceResource]);
        await writer.query("delete from audit.event where table_name='app_public.need' and row_pk->>'id'=$1", [raceNeed]);
        await writer.query("delete from app_public.operational_log where account_id=$1", [raceOwner]);
        await writer.query("delete from app_public.account where id=$1", [raceOwner]);
        await writer.query("commit");
      }
      observer.release();
      writer.release();
    }
  });
});