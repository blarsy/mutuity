import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildClientSchema, buildSchema, getIntrospectionQuery, parse, print, visit } from "graphql";
import { Client } from "pg";
import { loginWithGraphqlSessionCookie, seedDemoAccount } from "./auth-test-helpers";

jest.setTimeout(120000);
// Commits fixtures: opt in only with a disposable DB and a backend using that DB.
const describeHttp = process.env.TEST_EXCLUDE_UNLOCATED_HTTP === "1" &&
  process.env.TEST_DATABASE_URL && process.env.TEST_BACKEND_URL ? describe : describe.skip;
const root = path.resolve(__dirname, "../../..");
const webNeed = "frontend/src/features/needs/needs.queries.ts";
const webResource = "frontend/src/features/resources/resources.queries.ts";
const mobile = "mobile-app/src/services/graphql/operations/index.ts";
const operations = [
  ["need", webNeed, "PUBLIC_NEEDS_QUERY"],
  ["resource", webResource, "PUBLIC_RESOURCES_QUERY"],
  ["need", mobile, "SEARCH_NEEDS_QUERY"],
  ["resource", mobile, "SEARCH_RESOURCES_QUERY"]
] as const;

function operation(file: string, name: string, revision?: string) {
  const source = revision
    ? execFileSync("git", ["show", `${revision}:${file}`], { cwd: root, encoding: "utf8" })
    : readFileSync(path.join(root, file), "utf8");
  const match = source.match(new RegExp(`export const ${name} = gql\\x60([\\s\\S]*?)\\x60;`));
  if (!match) throw new Error(`Missing GraphQL operation ${name} in ${file}`);
  return match[1];
}

function legacyOperation(source: string) {
  return print(visit(parse(source), {
    VariableDefinition(node) { return node.variable.name.value === "excludeUnlocated" ? null : undefined; },
    Argument(node) { return node.name.value === "excludeUnlocated" ? null : undefined; }
  }));
}

describeHttp("exclude unlocated through the actual GraphQL HTTP endpoint", () => {
  const prefix = `unlocated-http-${randomUUID()}`;
  const listings: Record<string, Record<string, string>> = { need: {}, resource: {} };
  let campaign: string;
  let cookie: string;
  let viewerId: string;

  beforeAll(async () => {
    const owner = await seedDemoAccount({ identifier: `${prefix}-owner@example.com` });
    const viewer = await seedDemoAccount({ identifier: `${prefix}-viewer@example.com` });
    viewerId = viewer.accountId;
    cookie = await loginWithGraphqlSessionCookie(viewer.identifier, viewer.password);
    const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await db.connect();
    try {
      campaign = (await db.query(`insert into app_public.campaign
        (creator_account_id,title,theme,rewards_multiplier,airdrop_amount,start_at,airdrop_at,end_at,moderation_status)
        values($1,$2,'test',5,3000,now()-interval '3 days',now()-interval '2 days',now()+interval '2 days','approved') returning id`,
      [owner.accountId, prefix])).rows[0].id;
      for (const kind of ["need", "resource"]) {
        await db.query(`insert into app_public.${kind}(creator_account_id,title,latitude,longitude,intensity)
          select $1,$2 || ' decoy ' || i,null,null,'sharing' from generate_series(1,55) i`, [owner.accountId, prefix]);
        if (kind === "need") await db.query(`update app_public.need set expires_at=now()+interval '1 hour'
          where creator_account_id=$1 and title like $2`, [owner.accountId, `${prefix} decoy %`]);
        for (const [label, lat, lon, criteria, active, expired] of [
          ["missing", null, null, true, true, false], ["lat", null, 0, true, true, false],
          ["lon", 0, null, true, true, false], ["located", 0.1, 0, true, true, false],
          ["other", 0.1, 0, false, true, false], ["far", 70, 0, true, true, false],
          ["inactive", 0.1, 0, true, false, false], ["expired", 0.1, 0, true, true, true]
        ] as const) {
          listings[kind][label] = (await db.query(`insert into app_public.${kind}
            (creator_account_id,title,latitude,longitude,intensity,is_active,expires_at,${kind === "need" ? "tooling_required" : "is_product"})
            values($1,$2,$3,$4,'sharing',$5,$6,$7) returning id`,
          [owner.accountId, `${prefix} target ${label}`, lat, lon, active, expired ? new Date(Date.now() - 60000) : null, criteria])).rows[0].id;
          await db.query(`insert into app_public.campaign_${kind}(campaign_id,${kind}_id,status,is_current)
            values($1,$2,'accepted',true)`, [campaign, listings[kind][label]]);
        }
      }
      await db.query("insert into app_public.resource_category_assignment(resource_id,category_code) values($1,1)", [listings.resource.located]);
      await db.query(`update app_public.need set competence_required=true,multiple_people_required=true,required_people_count=2
        where id=any($1::uuid[])`, [[listings.need.located, listings.need.other]]);
      await db.query(`update app_public.resource set is_service=$2,can_be_given=$2,can_be_exchanged=$2,
        can_be_taken_away=$2,can_be_delivered=$2 where id=$1`, [listings.resource.located, true]);
      await db.query(`update app_public.resource set is_service=$2,can_be_given=$2,can_be_exchanged=$2,
        can_be_taken_away=$2,can_be_delivered=$2 where id=$1`, [listings.resource.other, false]);
    } finally { await db.end(); }
  });

  async function post(query: string, variables: Record<string, unknown> = {}, authenticated = false) {
    const response = await fetch(`${process.env.TEST_BACKEND_URL}/graphql`, { method: "POST",
      headers: { "content-type": "application/json", ...(authenticated ? { cookie } : {}) },
      body: JSON.stringify({ query, variables }) });
    expect(response.status).toBe(200);
    const body = await response.json() as { data?: Record<string, any>; errors?: unknown };
    expect(body.errors).toBeUndefined();
    expect(body.data).toBeDefined();
    return body.data!;
  }

  it("matches all search argument types and defaults in the checked-in web schema", async () => {
    const introspection = await post(getIntrospectionQuery());
    const server = buildClientSchema(introspection as any).getQueryType()!;
    const checkedIn = buildSchema(readFileSync(path.join(root, "frontend/src/graphql/schema.graphql"), "utf8")).getQueryType()!;
    for (const field of ["searchNeeds", "searchResources"]) {
      const args = (query: typeof server) => query.getFields()[field].args.map(arg => ({
        name: arg.name, type: String(arg.type), defaultValue: arg.defaultValue
      })).sort((a, b) => a.name.localeCompare(b.name));
      expect(args(server)).toEqual(args(checkedIn));
      // PostGraphile does not expose the SQL default as a GraphQL default.
      expect(args(server)).toEqual(expect.arrayContaining([{ name: "excludeUnlocated", type: "Boolean", defaultValue: undefined }]));
    }
  });

  it.each([false, true])("runs exact web and mobile searches and resource options (authenticated=%s)", async authenticated => {
    expect((await post("query { authSession { authenticated role } }", {}, authenticated)).authSession)
      .toMatchObject({ authenticated, role: authenticated ? "identified_account" : "anonymous" });
    for (const [kind, file, name] of operations) {
      const current = operation(file, name);
      const revision = process.env.TEST_EXCLUDE_UNLOCATED_LEGACY_REVISION;
      const legacy = revision ? operation(file, name, revision) : legacyOperation(current);
      // When a revision is supplied, use its unmodified historical document and
      // also verify that only the new argument changed in the operation.
      if (revision) expect(print(parse(legacy))).toBe(legacyOperation(current));
      const field = kind === "need" ? "searchNeeds" : "searchResources";
      const base = { searchText: `${prefix} target`, latitude: "0", longitude: "0", limitCount: 50,
        first: 50, favorLocalResources: false, viewerId: authenticated ? viewerId : null, includeClaims: authenticated };
      const search = async (extra: Record<string, unknown> = {}, source = current) => {
        const data = await post(source, { ...base, ...extra }, authenticated);
        return (data[field].nodes as Array<{ id: string }>).map(node => node.id);
      };
      const expected = (labels: string[]) => labels.map(label => listings[kind][label]).sort();
      const omitted = await search();
      expect([...omitted].sort()).toEqual(expected(["missing", "lat", "lon", "located", "other"]));
      expect(await search({}, legacy)).toEqual(omitted);
      expect(await search({ excludeUnlocated: null })).toEqual(omitted);
      expect(await search({ excludeUnlocated: false })).toEqual(omitted);
      expect((await search({ excludeUnlocated: true })).sort()).toEqual(expected(["located", "other"]));
      expect((await search({ excludeUnlocated: true, campaignIds: [campaign], maxDistanceKm: "20" })).sort())
        .toEqual(expected(["located", "other"]));
      expect(await search({ excludeUnlocated: true, campaignIds: [randomUUID()] })).toEqual([]);
      expect(await search({ excludeUnlocated: true, maxDistanceKm: "5" })).toEqual([]);
      const filters = kind === "resource" ? { categoryCodes: [1], isProduct: "SET" }
        : file === mobile ? { intensities: ["SHARING"] } : { toolingRequired: "SET" };
      const combined = await search({ excludeUnlocated: true, campaignIds: [campaign], maxDistanceKm: "20", ...filters });
      expect(combined.sort()).toEqual(expected(kind === "need" && file === mobile ? ["located", "other"] : ["located"]));
      if (kind === "resource") {
        for (const option of ["isProduct", "isService", "canBeGiven", "canBeExchanged", "canBeTakenAway", "canBeDelivered"]) {
          expect(await search({ excludeUnlocated: true, campaignIds: [campaign], [option]: "SET" })).toEqual(expected(["located"]));
          expect(await search({ excludeUnlocated: true, campaignIds: [campaign], [option]: "UNSET" })).toEqual(expected(["other"]));
        }
        expect(await search({ excludeUnlocated: true, isProduct: "SET", isService: "SET", canBeGiven: "SET", canBeDelivered: "SET" })).toEqual(expected(["located"]));
        expect(await search({ excludeUnlocated: true, isProduct: "SET", isService: "UNSET" })).toEqual([]);
      }
      const capped = await search({ searchText: prefix, excludeUnlocated: false });
      expect(capped).toHaveLength(50);
      expect(capped).not.toContain(listings[kind].located);
      expect(capped).not.toContain(listings[kind].other);
      const beforeCap = await search({ searchText: prefix, excludeUnlocated: true });
      expect(beforeCap.sort()).toEqual(expected(["located", "other"]));
    }

    const categories = await post(operation(webResource, "RESOURCE_CATEGORY_OPTIONS_QUERY"), {}, authenticated);
    const mobileCategories = await post(operation(mobile, "RESOURCE_CATEGORIES_QUERY"), {}, authenticated);
    const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await db.connect();
    try {
      const expectedCategories = (await db.query(`select code,slug,label,label_fr as "labelFr",sort_order as "sortOrder"
        from app_public.resource_category where is_active order by code`)).rows;
      expect(categories.allResourceCategories.nodes).toEqual(expectedCategories);
      expect(mobileCategories.allResourceCategories.nodes).toEqual(expectedCategories.map(({ code, label, labelFr }) => ({ code, label, labelFr })));
    } finally { await db.end(); }
    const webOptions = await post(operation(webResource, "PUBLIC_RESOURCE_CAMPAIGN_FILTER_QUERY"), {}, authenticated);
    const mobileOptions = await post(operation(mobile, "LISTING_CAMPAIGNS_QUERY"), {}, authenticated);
    const linkable = await post(operation(mobile, "LINKABLE_CAMPAIGNS_QUERY"), {}, authenticated);
    expect(linkable.linkableCampaigns.nodes).toEqual(expect.arrayContaining([expect.objectContaining({ id: campaign })]));
    for (const options of [webOptions, mobileOptions]) {
      expect(options.allCampaigns.nodes).toEqual(expect.arrayContaining([expect.objectContaining({ id: campaign })]));
      expect(options.publicCampaignResourceLinks.nodes).toEqual(expect.arrayContaining([
        expect.objectContaining({ campaignId: campaign, resourceId: listings.resource.located })
      ]));
    }
  });
});