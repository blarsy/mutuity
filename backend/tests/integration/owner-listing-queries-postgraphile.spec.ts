import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { graphql, type GraphQLSchema } from "graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDisposable = databaseUrl && process.env.TEST_LIFECYCLE_DISPOSABLE === "1" ? describe : describe.skip;
jest.setTimeout(60000);

function operation(file: string, name: string) {
  const source = readFileSync(path.resolve(__dirname, "../../..", file), "utf8");
  const match = source.match(new RegExp(`export const ${name} = gql\\x60([\\s\\S]*?)\\x60;`));
  if (!match) throw new Error(`Missing ${name} in ${file}`);
  return match[1];
}

const cases = [
  ["web needs", "frontend/src/features/needs/needs.queries.ts", "MY_NEEDS_CONNECTION_QUERY", "allNeeds", "need"],
  ["web resources", "frontend/src/features/resources/resources.queries.ts", "MY_RESOURCES_CONNECTION_QUERY", "allResources", "resource"],
  ["mobile needs", "mobile-app/src/services/graphql/operations/index.ts", "MY_NEEDS_QUERY", "allNeeds", "need"],
  ["mobile resources", "mobile-app/src/services/graphql/operations/index.ts", "MY_RESOURCES_QUERY", "allResources", "resource"]
] as const;

describeDisposable("owner management queries against PostGraphile", () => {
  let pool: Pool;
  let client: PoolClient;
  let schema: GraphQLSchema;
  let owner: string;
  let viewer: string;
  let ids: string[];

  async function identity(role: "anonymous" | "identified_account", account = "") {
    await client.query("reset role");
    await client.query(`set local role ${role}`);
    await client.query("select set_config('jwt.claims.role',$1,true), set_config('jwt.claims.account_id',$2,true)", [role, account]);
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
    const accounts = await client.query(`insert into app_public.account(external_subject, display_name, activation_verified_at)
      values ($1,'Owner',now()),($2,'Viewer',now()) returning id`, [randomUUID(), randomUUID()]);
    [owner, viewer] = accounts.rows.map(row => row.id);
    ids = Array.from({ length: 4 }, () => randomUUID()).sort().reverse();
  });
  afterEach(async () => { await client.query("rollback"); });

  it.each(cases)("paginates %s including an inactive later-page listing only for its owner", async (_label, file, name, field, table) => {
    for (const id of ids) {
      await client.query(`insert into app_public.${table}(id,creator_account_id,title,intensity)
        values ($1,$2,'Owner listing','sharing')`, [id, owner]);
    }
    const query = operation(file, name);
    async function page(after: string | null) {
      const result = await graphql({ schema, source: query,
        variableValues: { creatorAccountId: owner, first: 2, after }, contextValue: { pgClient: client } });
      expect(result.errors?.map(error => error.message)).toBeUndefined();
      return result.data![field] as { nodes: Array<{ id: string; isActive: boolean }>; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
    }

    await identity("identified_account", owner);
    const initial = await page(null);
    expect(initial.nodes.map(node => node.id)).toEqual(ids.slice(0, 2));
    expect(initial.pageInfo.hasNextPage).toBe(true);
    const later = await page(initial.pageInfo.endCursor);
    expect(later.nodes.map(node => node.id)).toEqual(ids.slice(2));
    expect(later.pageInfo.hasNextPage).toBe(false);

    await client.query(`update app_public.${table} set is_active=false where id=$1`, [ids[2]]);
    const refreshed = await page((await page(null)).pageInfo.endCursor);
    expect(refreshed.nodes).toEqual(expect.arrayContaining([expect.objectContaining({ id: ids[2], isActive: false })]));

    for (const [role, account] of [["anonymous", ""], ["identified_account", viewer]] as const) {
      await identity(role, account);
      const first = await page(null);
      const second = await page(first.pageInfo.endCursor);
      expect([...first.nodes, ...second.nodes].map(node => node.id)).not.toContain(ids[2]);
    }
  });
});