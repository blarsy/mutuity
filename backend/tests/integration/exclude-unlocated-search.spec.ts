import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { graphql, type GraphQLSchema } from "graphql";
import { Pool, type PoolClient } from "pg";
import { createPostGraphileSchema } from "postgraphile";

jest.setTimeout(60000);
// Transactional DDL and fixtures must only run against an explicit disposable DB.
const describeDatabase = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const migration = readFileSync(path.resolve(__dirname, "../../../database/migrations/186_exclude_unlocated_search.sql"), "utf8")
  .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");
const previousMigration = readFileSync(path.resolve(__dirname, "../../../database/migrations/185_campaign_search_filter.sql"), "utf8")
  .replace(/^begin;\s*/i, "").replace(/\s*commit;\s*$/i, "");

describeDatabase("exclude unlocated search through PostGraphile", () => {
  let pool: Pool;
  let client: PoolClient;
  let schema: GraphQLSchema;
  let owner: string;
  let campaign: string;
  const prefix = `unlocated-${randomUUID()}`;
  const listings: Record<string, Record<string, string>> = { need: {}, resource: {} };

  async function id(sql: string, values: unknown[] = []) {
    return (await client.query<{ id: string }>(sql, values)).rows[0].id;
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    client = await pool.connect();
    await client.query("begin");
    await client.query(migration);
    await client.query(migration);
    owner = await id("insert into app_public.account(external_subject,role_name) values($1,'identified_account') returning id", [`${prefix}@example.com`]);
    campaign = await id(`insert into app_public.campaign
      (creator_account_id,title,theme,rewards_multiplier,airdrop_amount,start_at,airdrop_at,end_at,moderation_status)
      values($1,$2,'test',5,3000,now()-interval '3 days',now()-interval '2 days',now()+interval '2 days','approved') returning id`, [owner, prefix]);
    for (const kind of ["need", "resource"] as const) {
      // With local preference off, these unlocated rows outrank the located
      // target. Filtering after the inner limit would therefore return none.
      await client.query(`insert into app_public.${kind} (creator_account_id,title,latitude,longitude,intensity)
        select $1,$2 || ' decoy ' || i,null,null,'sharing' from generate_series(1,55) i`, [owner, prefix]);
      for (const [label, lat, lon, active, expired, criteria] of [
        ["bothMissing", null, null, true, false, true],
        ["latMissing", null, 0, true, false, true],
        ["lonMissing", 0, null, true, false, true],
        ["located", 0.1, 0, true, false, true],
        ["otherCriteria", 0.1, 0, true, false, false],
        ["far", 70, 0, true, false, true],
        ["inactive", 0.1, 0, false, false, true],
        ["expired", 0.1, 0, true, true, true]
      ] as const) {
        listings[kind][label] = await id(`insert into app_public.${kind}
          (creator_account_id,title,latitude,longitude,intensity,is_active,expires_at,${kind === "need" ? "tooling_required" : "is_product"})
          values($1,$2,$3,$4,'sharing',$5,$6,$7) returning id`,
        [owner, `${prefix} target ${label}`, lat, lon, active, expired ? new Date(Date.now() - 60000) : null, criteria]);
        await client.query(`insert into app_public.campaign_${kind}(campaign_id,${kind}_id,status,is_current)
          values($1,$2,'accepted',true)`, [campaign, listings[kind][label]]);
      }
    }
    await client.query("insert into app_public.resource_category_assignment(resource_id,category_code) values($1,1)", [listings.resource.located]);
    schema = await createPostGraphileSchema(client, ["app_public"], { ignoreRBAC: false, ignoreIndexes: false });
  });

  afterAll(async () => {
    if (client) {
      try { await client.query("rollback"); } finally { client.release(); }
    }
    await pool?.end();
  });

  it("preserves every result field and order from migration 185 when the new flag is omitted", async () => {
    const snapshot = async () => {
      const results = [];
      for (const kind of ["need", "resource"]) {
        for (const [favor, distance, campaigns] of [
          [true, null, null], [false, null, null], [null, "5", null], [false, null, [campaign]]
        ]) {
          results.push((await client.query(`select to_jsonb(s) as value from app_public.search_${kind}s(
            search_text => $1, latitude => 0, longitude => 0, favor_local_resources => $2,
            max_distance_km => $3, campaign_ids => $4, limit_count => 50) s`, [prefix, favor, distance, campaigns])).rows);
        }
      }
      return results;
    };
    await client.query(previousMigration);
    const previous = await snapshot();
    await client.query(migration);
    expect(await snapshot()).toEqual(previous);
  });

  it("keeps one compatible security-definer signature and the existing role privileges", async () => {
    const { rows } = await client.query(`select p.proname,p.oid::regprocedure::text as signature,
      pg_get_function_arguments(p.oid) as arguments,p.prosecdef,p.proconfig,obj_description(p.oid,'pg_proc') as comment,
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
      expect(row.signature).toMatch(/uuid\[\],boolean\)$/);
      expect(row.arguments).toMatch(/exclude_unlocated boolean DEFAULT false/);
      expect(row.proconfig).toContain("search_path=app_public, app_private, public");
    }
    await expect(client.query(`select count(*) from app_public.search_needs(
      null,null,null,null,'no-such-search','neutral','neutral','neutral','neutral',50,true,null,null,null)`)).resolves.toBeDefined();
    await expect(client.query(`select count(*) from app_public.search_resources(
      null,null,null,null,'no-such-search',null,'neutral','neutral','neutral','neutral','neutral','neutral',50,true,null,null)`)).resolves.toBeDefined();
  });

  it.each(["anonymous", "identified_account"] as const)("preserves defaults and filters partial coordinates before the cap for %s", async role => {
    await client.query(`set local role ${role}`);
    await client.query("select set_config('jwt.claims.role',$1,true),set_config('jwt.claims.account_id',$2,true)", [role, role === "anonymous" ? "" : owner]);
    for (const kind of ["need", "resource"] as const) {
      const field = kind === "need" ? "searchNeeds" : "searchResources";
      const execute = async (args: string, variables: Record<string, unknown> = {}) => {
        const result = await graphql({ schema, source: `query($text:String!,$flag:Boolean,$campaigns:[UUID],$distance:BigFloat,$limit:Int) {
          ${field}(searchText:$text,latitude:"0",longitude:"0",favorLocalResources:false,${args}) { nodes { id } }
        }`, variableValues: { text: `${prefix} target`, flag: null, campaigns: null, distance: null, limit: 50, ...variables },
        contextValue: { pgClient: client } });
        expect(result.errors?.map(error => error.message)).toBeUndefined();
        return (result.data as any)[field].nodes.map((node: { id: string }) => node.id) as string[];
      };
      // Use all variables to keep the GraphQL document valid when omitting only the argument.
      const common = "campaignIds:$campaigns,maxDistanceKm:$distance,limitCount:$limit";
      const omittedResult = await graphql({ schema, source: `query($text:String!){ ${field}(searchText:$text,latitude:"0",longitude:"0",favorLocalResources:false) { nodes { id } } }`,
        variableValues: { text: `${prefix} target` }, contextValue: { pgClient: client } });
      expect(omittedResult.errors).toBeUndefined();
      const omitted = ((omittedResult.data as any)[field].nodes as Array<{ id: string }>).map(node => node.id);
      const nullFlag = await execute(`${common},excludeUnlocated:$flag`);
      const falseFlag = await execute(`${common},excludeUnlocated:$flag`, { flag: false });
      expect(nullFlag).toEqual(omitted);
      expect(falseFlag).toEqual(omitted);
      expect(omitted.sort()).toEqual(["bothMissing", "latMissing", "lonMissing", "located", "otherCriteria"].map(key => listings[kind][key]).sort());
      const located = await execute(`${common},excludeUnlocated:$flag`, { flag: true });
      expect(located.sort()).toEqual([listings[kind].located, listings[kind].otherCriteria].sort());
      const campaignLocated = await execute(`${common},excludeUnlocated:$flag`, { flag: true, campaigns: [campaign] });
      expect(campaignLocated.sort()).toEqual(located.sort());
      expect((await execute(`${common},excludeUnlocated:$flag`, { flag: true, campaigns: [] })).sort()).toEqual(located.sort());
      expect(await execute(`${common},excludeUnlocated:$flag`, { flag: true, campaigns: [randomUUID()] })).toEqual([]);
      expect(await execute(`${common},excludeUnlocated:$flag`, { flag: true, distance: "5" })).toEqual([]);
      expect(await execute(`${common},excludeUnlocated:$flag`, { flag: false, distance: "5" })).toEqual([]);
      expect((await execute(`${common},excludeUnlocated:$flag`, { flag: true, distance: "20" })).sort()).toEqual(located.sort());
      const criteria = kind === "need" ? "intensities:[SHARING],toolingRequired:SET" : "categoryCodes:[1],isProduct:SET";
      expect(await execute(`${common},excludeUnlocated:$flag,${criteria}`, { flag: true, campaigns: [campaign] })).toEqual([listings[kind].located]);
      const local = await graphql({ schema, source: `query($text:String!,$campaigns:[UUID]) {
        ${field}(searchText:$text,latitude:"0",longitude:"0",favorLocalResources:true,
          campaignIds:$campaigns,excludeUnlocated:true) { nodes { id } }
      }`, variableValues: { text: `${prefix} target`, campaigns: [campaign] }, contextValue: { pgClient: client } });
      expect(local.errors).toBeUndefined();
      expect(((local.data as any)[field].nodes as Array<{ id: string }>).map(node => node.id).sort()).toEqual(located.sort());
      const capped = await execute(`${common},excludeUnlocated:$flag`, { text: prefix, flag: false, limit: 50 });
      expect(capped).toHaveLength(50);
      expect(capped).not.toContain(listings[kind].located);
      const prelimit = await execute(`${common},excludeUnlocated:$flag`, { text: prefix, flag: true, limit: 50 });
      expect(prelimit).toContain(listings[kind].located);
      expect(prelimit).toHaveLength(2);
      expect(await execute(`${common},excludeUnlocated:$flag`, { text: prefix, flag: true, limit: 1 })).toHaveLength(1);
    }
    await client.query("reset role");
  });
});