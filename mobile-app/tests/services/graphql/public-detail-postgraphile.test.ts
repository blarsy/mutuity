import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { print } from "graphql";
import type { GraphQLSchema } from "../../../../node_modules/graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";
import { apolloClient } from "../../../src/services/graphql/client";
import { deleteNeedById, fetchMyNeeds, fetchNeedById } from "../../../src/services/graphql/needs";
import { deleteResourceById, fetchMyResources, fetchPublicResourceWithState } from "../../../src/services/graphql/resources";
import { fetchPublicProfileWithState } from "../../../src/services/graphql/profile";

// PostGraphile resolves GraphQL from the repository root; the mobile app has
// its own copy, and schema instances cannot be mixed across those packages.
const serverGraphql: typeof import("../../../../node_modules/graphql") = require("../../../../node_modules/graphql");

jest.mock("../../../src/services/graphql/client", () => {
  const { ApolloClient, ApolloLink, InMemoryCache } = require("@apollo/client");
  return { apolloClient: new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.empty() }) };
});

// Never target a development/production database: this test creates fixtures and
// switches database roles, and requires an explicitly designated disposable DB.
const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;

describeDatabase("mobile public detail services through PostGraphile", () => {
  let pool: Pool;
  let db: PoolClient;
  let schema: GraphQLSchema;
  let owner: string;
  let other: string;
  let need: string;
  let resource: string;

  const identity = async (role: "anonymous" | "identified_account" | "admin", account = "") => {
    await db.query("reset role");
    await db.query(`set local role ${role}`);
    await db.query("select set_config('jwt.claims.role',$1,true), set_config('jwt.claims.account_id',$2,true)", [role, account]);
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl });
    db = await pool.connect();
    schema = await createPostGraphileSchema(db, ["app_public"], {
      ignoreRBAC: false, ignoreIndexes: false, dynamicJson: true, setofFunctionsContainNulls: false
    });
    (apolloClient as ApolloClient).setLink(new ApolloLink(operation => new Observable(observer => {
      void serverGraphql.graphql({ schema, source: print(operation.query), variableValues: operation.variables, contextValue: { pgClient: db } })
        .then(result => { observer.next(result as unknown as ApolloLink.Result); observer.complete(); }, error => observer.error(error));
    })));
  }, 60000);
  afterAll(async () => { db?.release(); await pool?.end(); });

  beforeEach(async () => {
    await db.query("begin");
    const accounts = await db.query<{ id: string }>(`insert into app_public.account
      (external_subject, display_name, bio, activation_verified_at)
      values ($1,'Mobile owner','Profile text',now()),($2,'Mobile viewer',null,now()) returning id`,
    [`mobile-owner-${randomUUID()}@example.com`, `mobile-viewer-${randomUUID()}@example.com`]);
    owner = accounts.rows[0]!.id;
    other = accounts.rows[1]!.id;
    need = (await db.query<{ id: string }>(`insert into app_public.need (creator_account_id,title,intensity)
      values ($1,'Mobile need','sharing') returning id`, [owner])).rows[0]!.id;
    resource = (await db.query<{ id: string }>(`insert into app_public.resource (creator_account_id,title,intensity)
      values ($1,'Mobile resource','sharing') returning id`, [owner])).rows[0]!.id;
  });
  afterEach(async () => { await db.query("rollback"); });

  it("returns deleted owner listings through the actual web queries and mobile services, but not to other viewers", async () => {
    const webQuery = (kind: "needs" | "resources") => {
      const source = readFileSync(path.resolve(__dirname, `../../../../frontend/src/features/${kind}/${kind}.queries.ts`), "utf8");
      const match = source.match(new RegExp(`export const MY_${kind.toUpperCase()}_CONNECTION_QUERY = gql\\x60([\\s\\S]*?)\\x60`));
      if (!match) throw new Error(`Missing ${kind} management query`);
      return match[1]!;
    };
    const queryWeb = async (kind: "needs" | "resources") => {
      const result = await serverGraphql.graphql({ schema, source: webQuery(kind), variableValues: { creatorAccountId: owner, first: 10 }, contextValue: { pgClient: db } });
      expect(result.errors?.map(error => error.message)).toBeUndefined();
      return (result.data as any)[kind === "needs" ? "allNeeds" : "allResources"].nodes;
    };

    await identity("identified_account", owner);
    expect(await deleteNeedById(need)).toMatchObject({ ok: true });
    expect(await deleteResourceById(resource)).toMatchObject({ ok: true });
    expect(await queryWeb("needs")).toEqual(expect.arrayContaining([expect.objectContaining({ id: need, isActive: false })]));
    expect(await queryWeb("resources")).toEqual(expect.arrayContaining([expect.objectContaining({ id: resource, isActive: false })]));
    expect(await fetchMyNeeds(owner)).toEqual(expect.arrayContaining([expect.objectContaining({ id: need, isActive: false })]));
    expect(await fetchMyResources({ creatorAccountId: owner })).toEqual(expect.arrayContaining([expect.objectContaining({ id: resource, isActive: false })]));
    expect(await fetchNeedById(need, owner)).toMatchObject({ id: need, isActive: false });
    expect(await fetchPublicResourceWithState(resource, owner)).toMatchObject({ state: "DELETED", resource: { id: resource, isActive: false } });

    await identity("identified_account", other);
    expect(await queryWeb("needs")).toEqual([]);
    expect(await queryWeb("resources")).toEqual([]);
    expect(await fetchMyNeeds(owner)).toEqual([]);
    expect(await fetchMyResources({ creatorAccountId: owner })).toEqual([]);
  });

  it("maps active, deleted and unverified states for owner, visitor and admin", async () => {
    await identity("anonymous");
    expect(await fetchNeedById(need)).toMatchObject({ title: "Mobile need", isActive: true });
    expect(await fetchPublicResourceWithState(resource, null)).toMatchObject({ state: "ACTIVE", resource: { title: "Mobile resource" } });
    expect(await fetchPublicProfileWithState(owner)).toMatchObject({ state: "ACTIVE", profile: { displayName: "Mobile owner" } });

    await db.query("reset role");
    await db.query("update app_public.need set is_active=false where id=$1", [need]);
    await db.query("update app_public.resource set is_active=false where id=$1", [resource]);
    await identity("identified_account", owner);
    expect(await fetchNeedById(need, owner)).toMatchObject({ isActive: false });
    expect(await fetchPublicResourceWithState(resource, owner)).toMatchObject({ state: "DELETED", resource: { isActive: false } });
    for (const role of ["anonymous", "identified_account", "admin"] as const) {
      await identity(role, role === "anonymous" ? "" : other);
      expect(await fetchNeedById(need, other)).toBeNull();
      expect(await fetchPublicResourceWithState(resource, other)).toEqual({ state: "DELETED", resource: null });
    }

    await db.query("reset role");
    await db.query("update app_public.account set activation_verified_at=null where id=$1", [owner]);
    await identity("identified_account", owner);
    expect(await fetchNeedById(need, owner)).toMatchObject({ isActive: false });
    expect(await fetchPublicResourceWithState(resource, owner)).toMatchObject({ state: "DELETED", resource: { isActive: false } });
    expect(await fetchPublicProfileWithState(owner)).toEqual({ state: "UNAVAILABLE", profile: null });
    await identity("admin", other);
    expect(await fetchNeedById(need, other)).toBeNull();
    expect(await fetchPublicResourceWithState(resource, other)).toEqual({ state: "UNAVAILABLE", resource: null });

    await db.query("reset role");
    await db.query("update app_public.need set is_active=true where id=$1", [need]);
    await db.query("update app_public.resource set is_active=true, expires_at=now()-interval '1 minute' where id=$1", [resource]);
    await identity("identified_account", owner);
    expect(await fetchNeedById(need, owner)).toMatchObject({ isActive: true });
    expect(await fetchPublicResourceWithState(resource, owner)).toMatchObject({ state: "ACTIVE", resource: { isActive: true } });
    await identity("identified_account", other);
    expect(await fetchNeedById(need, other)).toBeNull();
    expect(await fetchPublicResourceWithState(resource, other)).toEqual({ state: "UNAVAILABLE", resource: null });

    await db.query("reset role");
    await db.query("update app_public.need set is_active=false where id=$1", [need]);
    await db.query("update app_public.resource set is_active=false where id=$1", [resource]);
    await db.query("update app_public.account set external_subject='deleted-' || id::text where id=$1", [owner]);
    for (const role of ["anonymous", "identified_account", "admin"] as const) {
      await identity(role, role === "anonymous" ? "" : role === "admin" ? other : owner);
      expect(await fetchNeedById(need, role === "identified_account" ? owner : other)).toBeNull();
      expect(await fetchPublicResourceWithState(resource, role === "identified_account" ? owner : other)).toEqual({ state: "UNAVAILABLE", resource: null });
      expect(await fetchPublicProfileWithState(owner)).toEqual({ state: "DELETED", profile: null });
    }
  });
});