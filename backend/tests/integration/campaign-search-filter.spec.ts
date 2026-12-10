import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { graphql, type GraphQLSchema } from "graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";

jest.setTimeout(60000);

const database = path.resolve(__dirname, "../../../database");
const migration = readFileSync(path.join(database, "migrations/185_campaign_search_filter.sql"), "utf8");
const latestMigration = readFileSync(path.join(database, "migrations/186_exclude_unlocated_search.sql"), "utf8");
// Transactional DDL requires an explicitly supplied disposable owner database.
const describeDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;

it.each(["need/search_needs", "resource/search_resources"])("synchronizes %s with the self-contained migration", file => {
  const canonical = readFileSync(path.join(database, `functions/${file}.sql`), "utf8");
  const name = file.split("/")[1];
  expect(latestMigration).toContain(canonical.slice(canonical.indexOf(`create or replace function app_public.${name}(`)).trim());
  expect(latestMigration).not.toMatch(/^\s*\\i/m);
});

describeDatabase("campaign search filters through PostGraphile", () => {
  let pool: Pool;
  let client: PoolClient;
  let schema: GraphQLSchema;
  let owner: string;
  const prefix = `campaign-search-${randomUUID()}`;
  const campaigns: Record<string, string> = {};
  const listings: Record<string, Record<string, string>> = { need: {}, resource: {} };

  async function id(sql: string, values: unknown[] = []) {
    return (await client.query<{ id: string }>(sql, values)).rows[0].id;
  }

  async function setRole(role: "anonymous" | "identified_account") {
    await client.query(`set local role ${role}`);
    await client.query("select set_config('jwt.claims.role',$1,true), set_config('jwt.claims.account_id',$2,true)",
      [role, role === "anonymous" ? "" : owner]);
  }

  async function run(source: string, variables: Record<string, unknown> = {}) {
    const result = await graphql({ schema, source, variableValues: variables, contextValue: { pgClient: client } });
    expect(result.errors?.map(error => error.message)).toBeUndefined();
    return result.data as Record<string, any>;
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    client = await pool.connect();
    await client.query("begin");
    // Keep both the migration and all fixtures inside the same rollback.
    const ddl = migration.replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
    await client.query(ddl);
    await client.query(ddl); // safe to rerun, without introducing overloads
    owner = await id("insert into app_public.account(external_subject,role_name) values($1,'identified_account') returning id", [`${prefix}@example.com`]);
    for (const [label, status, start, airdrop, end] of [
      ["a", "approved", "-3 days", "-2 days", "+2 days"],
      ["b", "approved", "-3 days", "-2 days", "+2 days"],
      ["pending", "pending", "-3 days", "-2 days", "+2 days"],
      ["future", "approved", "+1 day", "+2 days", "+3 days"],
      ["ended", "approved", "-3 days", "-2 days", "-1 day"]
    ]) {
      campaigns[label] = await id(`insert into app_public.campaign
        (creator_account_id,title,theme,rewards_multiplier,airdrop_amount,start_at,airdrop_at,end_at,moderation_status)
        values($1,$2,'test',5,3000,now()+$3::interval,now()+$4::interval,now()+$5::interval,$6) returning id`,
      [owner, `${prefix}-${label}`, start, airdrop, end, status]);
    }

    for (const kind of ["need", "resource"]) {
      // Higher-ranked unlinked rows ensure matching links lie beyond the unfiltered 50.
      await client.query(`insert into app_public.${kind}
        (creator_account_id,title,location,latitude,longitude,intensity)
        select $1,$2 || ' decoy ' || i,'near',0,0,'sharing' from generate_series(1,55) i`, [owner, prefix]);
      for (const label of ["a", "b", "historical", "pendingLink", "rejectedLink", "pendingCampaign", "future", "ended", "inactive", "expired", "far", "criteria"]) {
        listings[kind][label] = await id(`insert into app_public.${kind}
          (creator_account_id,title,location,latitude,longitude,intensity,is_active,expires_at${kind === "need" ? ",tooling_required" : ",is_product"})
          values($1,$2,'target',$3,0,'sharing',$4,$5,$6) returning id`, [owner, `${prefix} ${label}`,
          label === "far" ? 70 : 0.2, label !== "inactive", label === "expired" ? new Date(Date.now() - 60000) : null,
          label !== "criteria"]);
        const campaign = ["b", "pendingCampaign", "future", "ended"].includes(label)
          ? campaigns[label === "pendingCampaign" ? "pending" : label] : campaigns.a;
        const status = label === "pendingLink" ? "pending" : label === "rejectedLink" ? "rejected" : "accepted";
        await client.query(`insert into app_public.campaign_${kind}(campaign_id,${kind}_id,status,is_current)
          values($1,$2,$3,$4)`, [campaign, listings[kind][label], status, ["a", "b", "pendingLink"].includes(label)]);
      }
      // One listing linked to two selected campaigns must appear once.
      await client.query(`insert into app_public.campaign_${kind}(campaign_id,${kind}_id,status,is_current)
        values($1,$2,'accepted',false)`, [campaigns.b, listings[kind].a]);
    }
    await client.query("insert into app_public.resource_category_assignment(resource_id,category_code) values($1,1)", [listings.resource.a]);
    schema = await createPostGraphileSchema(client, ["app_public"], { ignoreRBAC: false, ignoreIndexes: false });
  });

  afterAll(async () => {
    if (client) {
      try { await client.query("rollback"); } finally { client.release(); }
    }
    await pool?.end();
  });

  it("retains one definer signature per search, prior ACLs, comments and positional calls", async () => {
    const { rows } = await client.query(`select p.proname, p.oid::regprocedure::text as signature,
      p.prosecdef, p.proconfig, obj_description(p.oid,'pg_proc') as comment,
      has_function_privilege('anonymous',p.oid,'execute') as anonymous,
      has_function_privilege('identified_account',p.oid,'execute') as identified,
      has_function_privilege('admin',p.oid,'execute') as admin,
      exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
        where acl.grantee=0 and acl.privilege_type='EXECUTE') as public_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='app_public' and p.proname in ('search_needs','search_resources') order by p.proname`);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ prosecdef: true, anonymous: true, identified: true, admin: true,
        public_execute: row.proname === "search_resources",
        comment: row.proname === "search_needs" ? "@name searchNeeds" : "@name searchResources" });
      expect(row.signature).toContain("uuid[]");
      expect(row.proconfig).toContain("search_path=app_public, app_private, public");
    }
    await expect(client.query(`select count(*) from app_public.search_needs(
      null,null,null,null,'no-such-search','neutral','neutral','neutral','neutral',50,true,null,null)`)).resolves.toBeDefined();
    await expect(client.query(`select count(*) from app_public.search_resources(
      null,null,null,null,'no-such-search',null,'neutral','neutral','neutral','neutral','neutral','neutral',50,true,null)`)).resolves.toBeDefined();
  });

  it.each(["anonymous", "identified_account"] as const)("filters both listing kinds before the cap for %s", async role => {
    await setRole(role);
    for (const kind of ["need", "resource"] as const) {
      const field = kind === "need" ? "searchNeeds" : "searchResources";
      const linkField = kind === "need" ? "publicCampaignNeedLinks" : "publicCampaignResourceLinks";
      const itemField = `${kind}Id`;
      const query = `query Search($text:String!, $campaigns:[UUID], $limit:Int, $distance:BigFloat) {
        ${field}(searchText:$text,campaignIds:$campaigns,limitCount:$limit,latitude:"0",longitude:"0",maxDistanceKm:$distance) { nodes { id } }
        ${linkField} { nodes { campaignId ${itemField} } }
      }`;
      const search = async (campaignIds?: Array<string | null> | null, extra: Record<string, unknown> = {}) => {
        const data = await run(query, { text: prefix, limit: 50, ...(campaignIds === undefined ? {} : { campaigns: campaignIds }), ...extra });
        return { ids: (data[field].nodes as Array<{ id: string }>).map(node => node.id), links: data[linkField].nodes as Array<Record<string, string>> };
      };
      const omitted = await search();
      expect(omitted.ids).toHaveLength(50);
      expect(omitted.ids).not.toContain(listings[kind].a);
      expect((await search(null)).ids).toEqual(omitted.ids);
      expect((await search([])).ids).toEqual(omitted.ids);
      const legacy = await run(`query($text:String!) { ${field}(searchText:$text,latitude:"0",longitude:"0",limitCount:50) { nodes { id } } }`, { text: prefix });
      expect(legacy[field].nodes.map((node: { id: string }) => node.id)).toEqual(omitted.ids);

      const a = await search([campaigns.a]);
      expect(a.ids.sort()).toEqual(["a", "historical", "criteria"].map(label => listings[kind][label]).sort());
      const both = await search([campaigns.a, campaigns.b, campaigns.a, null]);
      expect(both.ids.sort()).toEqual(["a", "b", "historical", "criteria"].map(label => listings[kind][label]).sort());
      expect(new Set(both.ids).size).toBe(both.ids.length);
      const eligible = both.links.filter(link => [campaigns.a, campaigns.b].includes(link.campaignId))
        .map(link => link[itemField]);
      expect(both.ids.every(item => eligible.includes(item))).toBe(true);
      for (const invalid of ["pending", "future", "ended"]) expect((await search([campaigns[invalid]])).ids).toEqual([]);
      expect((await search([randomUUID()])).ids).toEqual([]);
      expect((await search([null])).ids).toEqual([]);
      expect((await search([campaigns.a], { limit: 1 })).ids).toHaveLength(1);
      expect((await search([campaigns.a], { distance: "5" })).ids).toEqual([]);

      const criteria = kind === "need"
        ? `intensities:[SHARING],toolingRequired:SET`
        : `categoryCodes:[1],isProduct:SET`;
      const data = await run(`query($text:String!,$campaigns:[UUID]) {
        ${field}(searchText:$text,campaignIds:$campaigns,latitude:"0",longitude:"0",${criteria}) { nodes { id } }
      }`, { text: prefix, campaigns: [campaigns.a] });
      const ids = data[field].nodes.map((node: { id: string }) => node.id);
      expect(ids).toContain(listings[kind].a);
      expect(ids).not.toContain(listings[kind].criteria);
      if (kind === "resource") expect(ids).toEqual([listings.resource.a]);
      const noText = await run(`query($campaigns:[UUID]) { ${field}(searchText:"no-match-ever",campaignIds:$campaigns) { nodes { id } } }`, { campaigns: [campaigns.a] });
      expect(noText[field].nodes).toEqual([]);
    }
    await client.query("reset role");
  });
});