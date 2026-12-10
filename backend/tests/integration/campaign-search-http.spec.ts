import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse, print, visit } from "graphql";
import { Client } from "pg";

import { loginWithGraphqlSessionCookie, seedDemoAccount } from "./auth-test-helpers";

jest.setTimeout(120000);

// These tests commit fixtures and require a separately started HTTP server. Never
// fall back to the developer database or backend for this opt-in suite.
const describeHttp = process.env.TEST_CAMPAIGN_SEARCH_HTTP === "1" &&
  process.env.TEST_DATABASE_URL && process.env.TEST_BACKEND_URL ? describe : describe.skip;
const root = path.resolve(__dirname, "../../..");

function operation(file: string, name: string) {
  const source = readFileSync(path.join(root, file), "utf8");
  const match = source.match(new RegExp(`export const ${name} = gql\\x60([\\s\\S]*?)\\x60;`));
  if (!match) throw new Error(`Missing GraphQL operation ${name} in ${file}`);
  return match[1];
}

function withoutCampaignFilter(source: string) {
  return print(visit(parse(source), {
    VariableDefinition(node) { return node.variable.name.value === "campaignIds" ? null : undefined; },
    Argument(node) { return node.name.value === "campaignIds" ? null : undefined; }
  }));
}

describeHttp("campaign search over the real GraphQL HTTP endpoint", () => {
  const prefix = `http-campaign-search-${randomUUID()}`;
  const campaigns: Record<string, string> = {};
  const listings: Record<string, Record<string, string>> = { need: {}, resource: {} };
  let cookie: string;
  let viewerId: string;

  beforeAll(async () => {
    const owner = await seedDemoAccount({ identifier: `${prefix}-owner@example.com` });
    const viewer = await seedDemoAccount({ identifier: `${prefix}-viewer@example.com` });
    viewerId = viewer.accountId;
    cookie = await loginWithGraphqlSessionCookie(viewer.identifier, viewer.password);
    const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await client.connect();
    try {
      for (const [label, status, start, airdrop, end] of [
        ["a", "approved", "-3 days", "-2 days", "+2 days"],
        ["b", "approved", "-3 days", "-2 days", "+2 days"],
        ["pending", "pending", "-3 days", "-2 days", "+2 days"],
        ["future", "approved", "+1 day", "+2 days", "+3 days"],
        ["ended", "approved", "-3 days", "-2 days", "-1 day"]
      ]) {
        const result = await client.query(`insert into app_public.campaign
          (creator_account_id,title,theme,rewards_multiplier,airdrop_amount,start_at,airdrop_at,end_at,moderation_status)
          values($1,$2,'test',5,3000,now()+$3::interval,now()+$4::interval,now()+$5::interval,$6) returning id`,
        [owner.accountId, `${prefix}-${label}`, start, airdrop, end, status]);
        campaigns[label] = result.rows[0].id;
      }
      for (const kind of ["need", "resource"]) {
        await client.query(`insert into app_public.${kind} (creator_account_id,title,location,latitude,longitude,intensity)
          select $1,$2 || ' decoy ' || i,'near',0,0,'sharing' from generate_series(1,55) i`, [owner.accountId, prefix]);
        for (const label of ["a", "b", "historical", "pendingLink", "rejectedLink", "pending", "future", "ended", "inactive", "expired", "far"]) {
          const result = await client.query(`insert into app_public.${kind}
            (creator_account_id,title,location,latitude,longitude,intensity,is_active,expires_at)
            values($1,$2,'target',$3,0,'sharing',$4,$5) returning id`,
          [owner.accountId, `${prefix} ${label}`, label === "far" ? 70 : 0.2,
            label !== "inactive", label === "expired" ? new Date(Date.now() - 60000) : null]);
          listings[kind][label] = result.rows[0].id;
          const campaign = ["b", "pending", "future", "ended"].includes(label) ? campaigns[label] : campaigns.a;
          const status = label === "pendingLink" ? "pending" : label === "rejectedLink" ? "rejected" : "accepted";
          await client.query(`insert into app_public.campaign_${kind}(campaign_id,${kind}_id,status,is_current)
            values($1,$2,$3,$4)`, [campaign, result.rows[0].id, status, ["a", "b", "pendingLink"].includes(label)]);
        }
        // A single result belongs to both campaigns, including an accepted historical link.
        await client.query(`insert into app_public.campaign_${kind}(campaign_id,${kind}_id,status,is_current)
          values($1,$2,'accepted',false)`, [campaigns.b, listings[kind].a]);
      }
    } finally {
      await client.end();
    }
  });

  async function post(query: string, variables: Record<string, unknown>, authenticated: boolean) {
    const response = await fetch(`${process.env.TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(authenticated ? { cookie } : {}) },
      body: JSON.stringify({ query, variables })
    });
    expect(response.status).toBe(200);
    const body = await response.json() as { data?: Record<string, any>; errors?: unknown };
    expect(body.errors).toBeUndefined();
    expect(body.data).toBeDefined();
    return body.data!;
  }

  it.each([false, true])("runs web and mobile selection, clearing and legacy operations (authenticated=%s)", async authenticated => {
    const session = await post("query { authSession { authenticated role } }", {}, authenticated);
    expect(session.authSession).toMatchObject({ authenticated, role: authenticated ? "identified_account" : "anonymous" });
    for (const [kind, file, name] of [
      ["need", "frontend/src/features/needs/needs.queries.ts", "PUBLIC_NEEDS_QUERY"],
      ["resource", "frontend/src/features/resources/resources.queries.ts", "PUBLIC_RESOURCES_QUERY"],
      ["need", "mobile-app/src/services/graphql/operations/index.ts", "SEARCH_NEEDS_QUERY"],
      ["resource", "mobile-app/src/services/graphql/operations/index.ts", "SEARCH_RESOURCES_QUERY"]
    ]) {
      const source = operation(file, name);
      const field = kind === "need" ? "searchNeeds" : "searchResources";
      const vars = { searchText: prefix, latitude: "0", longitude: "0", limitCount: 50,
        viewerId: authenticated ? viewerId : null, includeClaims: authenticated };
      const search = async (campaignIds?: Array<string | null> | null, legacy = false) => {
        const data = await post(legacy ? withoutCampaignFilter(source) : source,
          { ...vars, ...(campaignIds === undefined ? {} : { campaignIds }) }, authenticated);
        return (data[field].nodes as Array<{ id: string }>).map(node => node.id);
      };
      const expected = (labels: string[]) => labels.map(label => listings[kind][label]).sort();
      const baseline = await search();
      expect(baseline).toHaveLength(50);
      expect(baseline).not.toContain(listings[kind].a);
      expect(await search(undefined, true)).toEqual(baseline);
      expect((await search([campaigns.a])).sort()).toEqual(expected(["a", "historical"]));
      const both = await search([campaigns.a, campaigns.b, campaigns.a, null]);
      expect(both.sort()).toEqual(expected(["a", "b", "historical"]));
      expect(new Set(both).size).toBe(both.length);
      expect((await search([campaigns.b])).sort()).toEqual(expected(["a", "b"]));
      expect(await search([])).toEqual(baseline);
      expect(await search(null)).toEqual(baseline);
      expect(await search()).toEqual(baseline);
      for (const label of ["pending", "future", "ended"]) expect(await search([campaigns[label]])).toEqual([]);
      expect(await search([randomUUID()])).toEqual([]);
      expect(await search([null])).toEqual([]);
    }
  });
});