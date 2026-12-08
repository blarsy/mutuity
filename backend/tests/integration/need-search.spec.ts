import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

import { TEST_BACKEND_URL, TEST_DATABASE_URL, loginWithGraphqlSessionCookie, seedDemoAccount } from "./auth-test-helpers";
import { seedNeed } from "./need-test-helpers";

jest.setTimeout(30000);

describe("need search integration", () => {
  it("keeps the canonical search function synchronized with its migration", () => {
    const database = path.resolve(__dirname, "../../../database");
    const canonical = readFileSync(path.join(database, "functions/need/search_needs.sql"), "utf8");
    const migration = readFileSync(path.join(database, "migrations/184_need_search_intensity_filter.sql"), "utf8");
    const definition = canonical.split("create or replace function app_public.search_needs(")[1].split("\ncomment on function")[0];
    expect(migration).toContain(`create or replace function app_public.search_needs(${definition.trimEnd()}`);
    expect(migration).toContain(canonical.slice(canonical.indexOf("comment on function app_public.search_needs(")).trim());
  });

  it("retains one compatible search signature with restricted execution grants", async () => {
    const client = new Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    try {
      const { rows } = await client.query(`
        select p.oid::regprocedure::text as signature,
          p.prosecdef, obj_description(p.oid, 'pg_proc') as comment,
          has_function_privilege('anonymous', p.oid, 'execute') as anonymous,
          has_function_privilege('identified_account', p.oid, 'execute') as identified,
          has_function_privilege('admin', p.oid, 'execute') as admin,
          exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
                  where acl.grantee = 0 and acl.privilege_type = 'EXECUTE') as public_execute
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app_public' and p.proname = 'search_needs'
      `);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        prosecdef: true, comment: '@name searchNeeds', anonymous: true,
        identified: true, admin: true, public_execute: false
      });
      expect(rows[0].signature).toContain('need_intensity[]');
      const oldCall = await client.query(`
        select count(*)::integer as count from app_public.search_needs(
          null, null, null, null, 'nonexistent-intensity-test',
          'neutral', 'neutral', 'neutral', 'neutral', 50, true, null
        )
      `);
      expect(oldCall.rows[0].count).toBe(0);
    } finally {
      await client.end();
    }
  });

  it("filters intensities before the result cap for anonymous and authenticated searches", async () => {
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const prefix = `Intensity Search ${nonce}`;
    const creator = await seedDemoAccount({ identifier: `intensity-creator-${nonce}@example.com` });
    const viewer = await seedDemoAccount({ identifier: `intensity-viewer-${nonce}@example.com` });
    const cookie = await loginWithGraphqlSessionCookie(viewer.identifier, viewer.password);

    // All sharing needs score higher than the other intensities, placing those
    // matches beyond the unfiltered top 50 regardless of UUID or insertion order.
    await Promise.all(Array.from({ length: 55 }, (_, index) => seedNeed({
      creatorAccount: creator, title: `${prefix} sharing ${index}`, latitude: 50.6072, longitude: 3.3889,
      intensity: "sharing", proposedTopesAmount: 150
    })));
    const legUp = await seedNeed({
      creatorAccount: creator, title: `${prefix} leg up`, latitude: 50.6072, longitude: 3.3889,
      intensity: "leg_up", proposedTopesAmount: 50, toolingRequired: true, competenceRequired: true
    });
    const commitment = await seedNeed({
      creatorAccount: creator, title: `${prefix} commitment`, latitude: 50.6072, longitude: 3.3889,
      intensity: "commitment", proposedTopesAmount: 1500, toolingRequired: true, competenceRequired: true
    });
    const inactive = await seedNeed({
      creatorAccount: creator, title: `${prefix} inactive`, latitude: 50.6072, longitude: 3.3889,
      intensity: "leg_up", proposedTopesAmount: 50, isActive: false
    });
    const expired = await seedNeed({
      creatorAccount: creator, title: `${prefix} expired`, latitude: 50.6072, longitude: 3.3889,
      intensity: "leg_up", proposedTopesAmount: 50, expiresAt: new Date(Date.now() - 60000).toISOString()
    });
    const far = await seedNeed({
      creatorAccount: creator, title: `${prefix} far`, latitude: -50.6072, longitude: -176.6111,
      intensity: "leg_up", proposedTopesAmount: 50
    });

    type Node = { id: string; intensity: string; weightedScore: string };
    async function search(authenticated: boolean, intensities?: Array<string | null> | null, limit = 50, legacy = false) {
      const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(authenticated ? { Cookie: cookie } : {}) },
        body: JSON.stringify({
          query: `query NeedIntensitySearch($text: String!, ${legacy ? "" : "$intensities: [NeedIntensity],"} $limit: Int!, $lat: BigFloat!, $lon: BigFloat!) {
            authSession { authenticated role }
            searchNeeds(searchText: $text, ${legacy ? "" : "intensities: $intensities,"} limitCount: $limit,
              latitude: $lat, longitude: $lon) {
              nodes { id intensity weightedScore }
            }
          }`,
          variables: { text: prefix, ...(intensities === undefined ? {} : { intensities }), limit, lat: 50.6072, lon: 3.3889 }
        })
      });
      expect(response.status).toBe(200);
      const payload = (await response.json()) as {
        data?: { authSession: { authenticated: boolean; role: string }; searchNeeds: { nodes: Node[] } };
        errors?: Array<{ message: string }>;
      };
      expect(payload.errors).toBeUndefined();
      expect(payload.data?.authSession).toMatchObject({
        authenticated, role: authenticated ? "identified_account" : "anonymous"
      });
      expect(payload.data?.searchNeeds).toBeDefined();
      return payload.data!.searchNeeds.nodes;
    }

    for (const authenticated of [false, true]) {
      const omitted = await search(authenticated);
      expect(omitted).toHaveLength(50);
      expect(omitted.every(node => node.intensity === "SHARING")).toBe(true);
      expect(omitted.map(node => node.id)).not.toContain(legUp.id);
      expect(omitted.map(node => node.id)).not.toContain(commitment.id);
      expect(await search(authenticated, undefined, 50, true)).toEqual(omitted);
      expect(await search(authenticated, null)).toEqual(omitted);
      expect(await search(authenticated, [])).toEqual(omitted);

      const single = await search(authenticated, ["LEG_UP"]);
      expect(single.map(node => node.id)).toEqual([legUp.id]);
      expect(Number(single[0].weightedScore)).toBeLessThan(Number(omitted[49].weightedScore));
      const multiple = await search(authenticated, ["LEG_UP", "COMMITMENT"]);
      expect(multiple.map(node => node.id).sort()).toEqual([legUp.id, commitment.id].sort());
      for (const excluded of [inactive, expired, far]) {
        expect(multiple.map(node => node.id)).not.toContain(excluded.id);
      }
      expect((await search(authenticated, ["LEG_UP", null])).map(node => node.id)).toEqual([legUp.id]);
      expect(await search(authenticated, ["RARE_CONTRIBUTION"])).toEqual([]);
      expect(await search(authenticated, ["LEG_UP", "COMMITMENT"], 1)).toHaveLength(1);
    }
  });

  it("changes unlocated needs' weighted ranking without changing distance eligibility", async () => {
    const prefix = `Paris Need Ranking ${Date.now()}`;
    const creator = await seedDemoAccount({ identifier: `need-ranking-${Date.now()}@example.com` });
    const viewer = await seedDemoAccount({ identifier: `need-ranking-viewer-${Date.now()}@example.com` });
    const cookie = await loginWithGraphqlSessionCookie(viewer.identifier, viewer.password);
    const near = await seedNeed({ creatorAccount: creator, title: `${prefix} near`, latitude: 48.8666, longitude: 2.3522 });
    const unlocated = await seedNeed({ creatorAccount: creator, title: `${prefix} unlocated` });
    const partial = await seedNeed({ creatorAccount: creator, title: `${prefix} partial` });
    const far = await seedNeed({ creatorAccount: creator, title: `${prefix} far`, latitude: -48.8566, longitude: -177.6478 });
    await seedNeed({ creatorAccount: creator, title: `${prefix} inactive`, isActive: false });
    await seedNeed({ creatorAccount: creator, title: `${prefix} expired`, expiresAt: new Date(Date.now() - 60000).toISOString() });

    const client = new Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    let configuredDistance: number;
    try {
      await client.query("update app_public.need set location = null, latitude = null, longitude = null where id = $1", [unlocated.id]);
      await client.query("update app_public.need set location = null, latitude = 49, longitude = null where id = $1", [partial.id]);
      configuredDistance = Number((await client.query("select app_private.get_local_exchange_max_distance_km() as distance")).rows[0].distance);
    } finally {
      await client.end();
    }
    expect(configuredDistance).toBeGreaterThan(2);

    type Node = { id: string; closenessScore: string; easeOfSetupScore: string; expirationScore: string; weightedScore: string };
    async function search(favorLocal: boolean | null, distance: number | null, authenticated: boolean, text = prefix) {
      const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(authenticated ? { Cookie: cookie } : {}) },
        body: JSON.stringify({
          query: `query NeedRanking($text: String!, $favor: Boolean, $distance: BigFloat, $lat: BigFloat!, $lon: BigFloat!) {
            searchNeeds(searchText: $text, favorLocalResources: $favor, maxDistanceKm: $distance, latitude: $lat, longitude: $lon) {
              nodes { id closenessScore easeOfSetupScore expirationScore weightedScore }
            }
          }`,
          variables: { text, favor: favorLocal, distance, lat: 48.8566, lon: 2.3522 }
        })
      });
      expect(response.status).toBe(200);
      const payload = (await response.json()) as { data?: { searchNeeds: { nodes: Node[] } }; errors?: Array<{ message: string }> };
      expect(payload.errors).toBeUndefined();
      return payload.data?.searchNeeds.nodes ?? [];
    }

    for (const authenticated of [false, true]) {
      const local = await search(true, configuredDistance, authenticated);
      const nonlocal = await search(false, configuredDistance, authenticated);
      const expectedIds = [near.id, unlocated.id, partial.id].sort();
      expect(local.map(node => node.id).sort()).toEqual(expectedIds);
      expect(nonlocal.map(node => node.id).sort()).toEqual(expectedIds);
      expect(local[0]?.id).toBe(near.id);
      expect(nonlocal[nonlocal.length - 1]?.id).toBe(near.id);
      expect(local.map(node => node.id)).not.toContain(far.id);

      for (const id of [unlocated.id, partial.id]) {
        const localNode = local.find(node => node.id === id)!;
        const nonlocalNode = nonlocal.find(node => node.id === id)!;
        expect(Number(localNode.closenessScore)).toBeCloseTo(Math.max(0, 100 - configuredDistance), 2);
        expect(Number(nonlocalNode.closenessScore)).toBe(100);
        expect(Number(nonlocalNode.weightedScore) - Number(localNode.weightedScore))
          .toBeCloseTo((100 - Number(localNode.closenessScore)) * 0.5, 2);
        expect(localNode.easeOfSetupScore).toBe(nonlocalNode.easeOfSetupScore);
        expect(localNode.expirationScore).toBe(nonlocalNode.expirationScore);
      }
      expect(local.find(node => node.id === near.id)?.weightedScore)
        .toBe(nonlocal.find(node => node.id === near.id)?.weightedScore);
      for (const favorLocal of [false, true, null]) {
        expect((await search(favorLocal, configuredDistance / 2, authenticated)).map(node => node.id)).toEqual([near.id]);
        expect((await search(favorLocal, configuredDistance + 50, authenticated)).map(node => node.id).sort()).toEqual(expectedIds);
        expect((await search(favorLocal, null, authenticated, unlocated.title)).map(node => node.id)).toEqual([unlocated.id]);
      }
      expect((await search(null, configuredDistance, authenticated)).map(node => node.id)).toEqual(local.map(node => node.id));
    }
  });

  it("returns only active, non-expired needs ordered by weighted score and capped at 50 results", async () => {
    const prefix = `US1 Search ${Date.now()}`;
    const creator = await seedDemoAccount({
      identifier: `search-${Date.now()}@example.com`,
      displayName: "Search Creator"
    });

    await seedNeed({
      creatorAccount: creator,
      title: `${prefix} - Highest Rank`,
      description: `${prefix} visible need`,
      location: "Tournai centre",
      latitude: 50.6072,
      longitude: 3.3889,
      toolingRequired: false,
      competenceRequired: false,
      multiplePeopleRequired: false,
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
    });

    await seedNeed({
      creatorAccount: creator,
      title: `${prefix} - Lower Rank`,
      description: `${prefix} farther away need`,
      location: "Far away",
      latitude: 50.90,
      longitude: 4.20,
      toolingRequired: true,
      competenceRequired: true,
      multiplePeopleRequired: true,
      expiresAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString()
    });

    await seedNeed({
      creatorAccount: creator,
      title: `${prefix} - Expired`,
      description: `${prefix} expired need`,
      location: "Old need",
      latitude: 50.6072,
      longitude: 3.3889,
      expiresAt: new Date(Date.now() - 60 * 60 * 1000).toISOString()
    });

    await seedNeed({
      creatorAccount: creator,
      title: `${prefix} - Inactive`,
      description: `${prefix} inactive need`,
      location: "Hidden need",
      latitude: 50.6072,
      longitude: 3.3889,
      isActive: false,
      expiresAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString()
    });

    await Promise.all(
      Array.from({ length: 55 }, (_, index) =>
        seedNeed({
          creatorAccount: creator,
          title: `${prefix} - Bulk ${index + 1}`,
          description: `${prefix} bulk seeded need ${index + 1}`,
          location: `Bulk ${index + 1}`,
          latitude: 50.6072 + index * 0.0001,
          longitude: 3.3889 + index * 0.0001,
          expiresAt: new Date(Date.now() + (index + 2) * 60 * 60 * 1000).toISOString()
        })
      )
    );

    const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query SearchNeeds($searchText: String!, $latitude: BigFloat!, $longitude: BigFloat!) {
            searchNeeds(
              searchText: $searchText
              latitude: $latitude
              longitude: $longitude
              limitCount: 50
            ) {
              nodes {
                id
                title
                weightedScore
                closenessScore
                easeOfSetupScore
                expirationScore
              }
            }
          }
        `,
        variables: {
          searchText: prefix,
          latitude: 50.6072,
          longitude: 3.3889
        }
      })
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      data?: {
        searchNeeds: {
          nodes: Array<{
            id: string;
            title: string;
            weightedScore: string;
            closenessScore: string;
            easeOfSetupScore: string;
            expirationScore: string;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload.errors).toBeUndefined();

    const nodes = payload.data?.searchNeeds.nodes ?? [];
    expect(nodes).toHaveLength(50);
    expect(nodes.some(node => node.title.includes("Expired"))).toBe(false);
    expect(nodes.some(node => node.title.includes("Inactive"))).toBe(false);

    const highestRankIndex = nodes.findIndex(node => node.title === `${prefix} - Highest Rank`);
    expect(highestRankIndex).toBeGreaterThanOrEqual(0);
    expect(highestRankIndex).toBeLessThan(10);

    const weightedScores = nodes.map(node => Number(node.weightedScore));
    const sortedScores = [...weightedScores].sort((left, right) => right - left);
    expect(weightedScores).toEqual(sortedScores);
  });

  it("applies maxDistanceKm to proximity filtering", async () => {
    const prefix = `US1 Need Proximity ${Date.now()}`;
    const creator = await seedDemoAccount({
      identifier: `need-proximity-${Date.now()}@example.com`,
      displayName: "Need Proximity Creator"
    });

    await seedNeed({
      creatorAccount: creator,
      title: `${prefix} - Near`,
      description: `${prefix} near need`,
      location: "Tournai",
      latitude: 50.6072,
      longitude: 3.3889,
      expiresAt: null
    });

    await seedNeed({
      creatorAccount: creator,
      title: `${prefix} - Far`,
      description: `${prefix} far need`,
      location: "Mons",
      latitude: 50.4542,
      longitude: 3.9523,
      expiresAt: null
    });

    const response30 = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query SearchNeedsProximity(
            $searchText: String!
            $latitude: BigFloat!
            $longitude: BigFloat!
            $favorLocalResources: Boolean
            $maxDistanceKm: BigFloat
          ) {
            searchNeeds(
              searchText: $searchText
              latitude: $latitude
              longitude: $longitude
              favorLocalResources: $favorLocalResources
              maxDistanceKm: $maxDistanceKm
            ) {
              nodes {
                title
              }
            }
          }
        `,
        variables: {
          searchText: prefix,
          latitude: 50.6072,
          longitude: 3.3889,
          favorLocalResources: true,
          maxDistanceKm: 30
        }
      })
    });

    expect(response30.status).toBe(200);

    const payload30 = (await response30.json()) as {
      data?: {
        searchNeeds: {
          nodes: Array<{
            title: string;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload30.errors).toBeUndefined();

    const titles30 = (payload30.data?.searchNeeds.nodes ?? []).map(node => node.title);
    expect(titles30).toContain(`${prefix} - Near`);
    expect(titles30).not.toContain(`${prefix} - Far`);

    const response50 = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query SearchNeedsProximityWide(
            $searchText: String!
            $latitude: BigFloat!
            $longitude: BigFloat!
            $favorLocalResources: Boolean
            $maxDistanceKm: BigFloat
          ) {
            searchNeeds(
              searchText: $searchText
              latitude: $latitude
              longitude: $longitude
              favorLocalResources: $favorLocalResources
              maxDistanceKm: $maxDistanceKm
            ) {
              nodes {
                title
              }
            }
          }
        `,
        variables: {
          searchText: prefix,
          latitude: 50.6072,
          longitude: 3.3889,
          favorLocalResources: true,
          maxDistanceKm: 50
        }
      })
    });

    expect(response50.status).toBe(200);

    const payload50 = (await response50.json()) as {
      data?: {
        searchNeeds: {
          nodes: Array<{
            title: string;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload50.errors).toBeUndefined();

    const titles50 = (payload50.data?.searchNeeds.nodes ?? []).map(node => node.title);
    expect(titles50).toContain(`${prefix} - Near`);
    expect(titles50).toContain(`${prefix} - Far`);
  });
});
