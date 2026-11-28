import { Client } from "pg";

import {
  TEST_BACKEND_URL,
  TEST_DATABASE_URL,
  loginWithGraphqlSessionCookie,
  seedDemoAccount
} from "./auth-test-helpers";
import { seedResource } from "./resource-test-helpers";

jest.setTimeout(30000);

describe("resource search integration", () => {
  it("returns public resource details for legacy verified accounts without activation_verified_at", async () => {
    const creator = await seedDemoAccount({
      identifier: `resource-detail-legacy-${Date.now()}@example.com`,
      displayName: "Legacy Verified Resource Creator"
    });

    const resource = await seedResource({
      creatorAccount: creator,
      title: `US1 Resource Detail Legacy ${Date.now()}`,
      expiresAt: null
    });

    const client = new Client({
      connectionString: TEST_DATABASE_URL
    });

    await client.connect();

    try {
      await client.query(
        `
          update app_public.account
          set activation_verified_at = null
          where id = $1
        `,
        [creator.accountId]
      );
    } finally {
      await client.end();
    }

    const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query ResourceDetail($resourceId: UUID!) {
            resourceById(id: $resourceId) {
              id
              title
              isActive
              expiresAt
              accountByCreatorAccountId {
                id
                displayName
                externalSubject
                avatarUrl
              }
            }
          }
        `,
        variables: {
          resourceId: resource.id
        }
      })
    });

    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      data?: {
        resourceById: {
          id: string;
          title: string;
          isActive: boolean;
          expiresAt: string | null;
          accountByCreatorAccountId: {
            id: string;
            displayName: string | null;
            externalSubject: string;
            avatarUrl: string | null;
          } | null;
        } | null;
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload.errors).toBeUndefined();
    expect(payload.data?.resourceById?.id).toBe(resource.id);
    expect(payload.data?.resourceById?.title).toBe(resource.title);
    expect(payload.data?.resourceById?.expiresAt).toBeNull();
    expect(payload.data?.resourceById?.accountByCreatorAccountId?.id).toBe(creator.accountId);
    expect(payload.data?.resourceById?.accountByCreatorAccountId?.displayName).toBe(creator.displayName);
  });

  it("allows identified accounts to read public creator accounts on resource detail", async () => {
    const creator = await seedDemoAccount({
      identifier: `resource-detail-public-${Date.now()}@example.com`,
      displayName: "Public Resource Creator"
    });

    const resource = await seedResource({
      creatorAccount: creator,
      title: `Public creator detail resource ${Date.now()}`,
      expiresAt: null
    });

    const viewer = await seedDemoAccount({
      identifier: `resource-detail-viewer-${Date.now()}@example.com`,
      displayName: "Viewer User"
    });

    const sessionCookie = await loginWithGraphqlSessionCookie(viewer.identifier, viewer.password);

    const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie
      },
      body: JSON.stringify({
        query: `
          query ResourceDetail($resourceId: UUID!) {
            resourceById(id: $resourceId) {
              id
              accountByCreatorAccountId {
                id
                displayName
                externalSubject
              }
            }
          }
        `,
        variables: {
          resourceId: resource.id
        }
      })
    });

    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      data?: {
        resourceById: {
          id: string;
          accountByCreatorAccountId: {
            id: string;
            displayName: string | null;
            externalSubject: string;
          } | null;
        } | null;
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload.errors).toBeUndefined();
    expect(payload.data?.resourceById?.id).toBe(resource.id);
    expect(payload.data?.resourceById?.accountByCreatorAccountId?.id).toBe(creator.accountId);
    expect(payload.data?.resourceById?.accountByCreatorAccountId?.displayName).toBe(creator.displayName);
  });

  it("returns only active, non-expired resources ordered by closeness and creation recency", async () => {
    const prefix = `US1 Resource Search ${Date.now()}`;
    const creator = await seedDemoAccount({
      identifier: `resource-search-${Date.now()}@example.com`,
      displayName: "Resource Search Creator"
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Same Distance Older`,
      description: `${prefix} visible older resource`,
      location: "Tournai centre",
      latitude: 50.6072,
      longitude: 3.3889,
      expiresAt: null
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Same Distance Newer`,
      description: `${prefix} visible newer resource`,
      location: "Tournai centre",
      latitude: 50.6072,
      longitude: 3.3889,
      expiresAt: null
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Farther`,
      description: `${prefix} farther resource`,
      location: "Lille",
      latitude: 50.6292,
      longitude: 3.0573,
      expiresAt: null
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Expired`,
      description: `${prefix} expired resource`,
      location: "Old resource",
      latitude: 50.6072,
      longitude: 3.3889,
      expiresAt: new Date(Date.now() - 60 * 60 * 1000).toISOString()
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Inactive`,
      description: `${prefix} inactive resource`,
      location: "Hidden resource",
      latitude: 50.6072,
      longitude: 3.3889,
      isActive: false,
      expiresAt: null
    });

    const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query SearchResources($searchText: String!, $latitude: BigFloat!, $longitude: BigFloat!) {
            searchResources(
              searchText: $searchText
              latitude: $latitude
              longitude: $longitude
            ) {
              nodes {
                id
                title
                distanceKm
                createdAt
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
        searchResources: {
          nodes: Array<{
            id: string;
            title: string;
            distanceKm: string;
            createdAt: string;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload.errors).toBeUndefined();

    const nodes = payload.data?.searchResources.nodes ?? [];
    expect(nodes.some(node => node.title.includes("Expired"))).toBe(false);
    expect(nodes.some(node => node.title.includes("Inactive"))).toBe(false);

    expect(nodes[0]?.title).toBe(`${prefix} - Same Distance Newer`);
    expect(nodes[1]?.title).toBe(`${prefix} - Same Distance Older`);

    const fartherIndex = nodes.findIndex(node => node.title === `${prefix} - Farther`);
    expect(fartherIndex).toBeGreaterThan(1);
  });

  it("applies tri-state filters to resource modality flags", async () => {
    const prefix = `US1 Resource Flags ${Date.now()}`;
    const creator = await seedDemoAccount({
      identifier: `resource-flags-${Date.now()}@example.com`,
      displayName: "Resource Flag Creator"
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Gift Delivery`,
      canBeGiven: true,
      canBeDelivered: true,
      canBeExchanged: false
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Gift Pickup`,
      canBeGiven: true,
      canBeDelivered: false,
      canBeExchanged: false
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Exchange Only`,
      canBeGiven: false,
      canBeDelivered: false,
      canBeExchanged: true
    });

    const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query SearchResources(
            $searchText: String!
            $latitude: BigFloat!
            $longitude: BigFloat!
            $canBeGiven: TriStateFilter
            $canBeDelivered: TriStateFilter
          ) {
            searchResources(
              searchText: $searchText
              latitude: $latitude
              longitude: $longitude
              canBeGiven: $canBeGiven
              canBeDelivered: $canBeDelivered
            ) {
              nodes {
                title
                canBeGiven
                canBeDelivered
              }
            }
          }
        `,
        variables: {
          searchText: prefix,
          latitude: 50.6072,
          longitude: 3.3889,
          canBeGiven: "SET",
          canBeDelivered: "UNSET"
        }
      })
    });

    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      data?: {
        searchResources: {
          nodes: Array<{
            title: string;
            canBeGiven: boolean;
            canBeDelivered: boolean;
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload.errors).toBeUndefined();

    const titles = (payload.data?.searchResources.nodes ?? []).map(node => node.title);
    expect(titles).toContain(`${prefix} - Gift Pickup`);
    expect(titles).not.toContain(`${prefix} - Gift Delivery`);
    expect(titles).not.toContain(`${prefix} - Exchange Only`);
  });

  it("filters resources by the fixed system category codes", async () => {
    const prefix = `US1 Resource Categories ${Date.now()}`;
    const creator = await seedDemoAccount({
      identifier: `resource-categories-${Date.now()}@example.com`,
      displayName: "Resource Category Creator"
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Food`,
      categoryCodes: [3]
    });

    await seedResource({
      creatorAccount: creator,
      title: `${prefix} - Transport`,
      categoryCodes: [2]
    });

    const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query: `
          query SearchResourcesByCategory(
            $searchText: String!
            $latitude: BigFloat!
            $longitude: BigFloat!
            $categoryCodes: [Int!]
          ) {
            searchResources(
              searchText: $searchText
              latitude: $latitude
              longitude: $longitude
              categoryCodes: $categoryCodes
            ) {
              nodes {
                title
                categoryLabels
              }
            }
          }
        `,
        variables: {
          searchText: prefix,
          latitude: 50.6072,
          longitude: 3.3889,
          categoryCodes: [3]
        }
      })
    });

    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      data?: {
        searchResources: {
          nodes: Array<{
            title: string;
            categoryLabels: string[];
          }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    expect(payload.errors).toBeUndefined();

    const nodes = payload.data?.searchResources.nodes ?? [];
    const titles = nodes.map(node => node.title);

    expect(titles).toContain(`${prefix} - Food`);
    expect(titles).not.toContain(`${prefix} - Transport`);
    expect(nodes[0]?.categoryLabels).toContain("Food & beverage");
  });

  describe("proximity filtering (T094)", () => {
    it("only changes ranking when favoring local resources, at both wide and narrow distances", async () => {
      const prefix = `Paris Ranking ${Date.now()}`;
      const creator = await seedDemoAccount({
        identifier: `paris-ranking-${Date.now()}@example.com`,
        displayName: "Paris Ranking Creator"
      });
      const viewer = await seedDemoAccount({
        identifier: `paris-ranking-viewer-${Date.now()}@example.com`,
        displayName: "Paris Ranking Viewer"
      });
      const cookie = await loginWithGraphqlSessionCookie(viewer.identifier, viewer.password);
      const near = await seedResource({
        creatorAccount: creator, title: `${prefix} near`, latitude: 48.8666, longitude: 2.3522
      });
      const unlocated = await seedResource({
        creatorAccount: creator, title: `${prefix} unlocated`, location: null, latitude: null, longitude: null
      });
      const far = await seedResource({
        creatorAccount: creator, title: `${prefix} far`, latitude: 50.85, longitude: 4.35
      });

      async function search(favorLocalResources: boolean, maxDistanceKm: number, authenticated: boolean, searchText = prefix) {
        const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(authenticated ? { Cookie: cookie } : {}) },
          body: JSON.stringify({
            query: `query SearchParis($searchText: String!, $favor: Boolean!, $distance: BigFloat!, $lat: BigFloat!, $lng: BigFloat!) {
              searchResources(latitude: $lat, longitude: $lng, searchText: $searchText,
                favorLocalResources: $favor, maxDistanceKm: $distance) {
                nodes { id distanceKm }
              }
            }`,
            variables: { searchText, favor: favorLocalResources, distance: maxDistanceKm, lat: 48.8566, lng: 2.3522 }
          })
        });
        expect(response.status).toBe(200);
        const payload = (await response.json()) as {
          data?: { searchResources: { nodes: Array<{ id: string; distanceKm: string }> } };
          errors?: Array<{ message: string }>;
        };
        expect(payload.errors).toBeUndefined();
        return payload.data?.searchResources.nodes ?? [];
      }

      for (const authenticated of [false, true]) {
        const local = await search(true, 50, authenticated);
        const neutral = await search(false, 50, authenticated);
        expect(local.map(node => node.id)).toEqual([near.id, unlocated.id]);
        expect(neutral.map(node => node.id)).toEqual([unlocated.id, near.id]);
        expect(Number(local[1]?.distanceKm)).toBe(50);
        expect(Number(neutral[0]?.distanceKm)).toBe(0);
        expect(local.map(node => node.id)).not.toContain(far.id);

        const narrowLocal = await search(true, 30, authenticated);
        const narrowNeutral = await search(false, 30, authenticated);
        expect(narrowLocal.map(node => node.id)).toEqual([near.id]);
        expect(narrowNeutral.map(node => node.id)).toEqual([near.id]);
        for (const favorLocal of [false, true]) {
          expect((await search(favorLocal, 50, authenticated, unlocated.title)).map(node => node.id))
            .toEqual([unlocated.id]);
          expect((await search(favorLocal, 100, authenticated)).map(node => node.id).sort())
            .toEqual([near.id, unlocated.id].sort());
        }
      }
    });

    it("returns unlocated resources at end when favorLocalResources=true", async () => {
      const prefix = `US1 Proximity Unlocated ${Date.now()}`;
      const creator = await seedDemoAccount({
        identifier: `proximity-unlocated-${Date.now()}@example.com`,
        displayName: "Proximity Test Creator"
      });

      // Located resource
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Located`,
        description: "Located resource in Tournai",
        location: "Tournai centre",
        latitude: 50.6072,
        longitude: 3.3889,
        expiresAt: null
      });

      // Unlocated resource (no latitude/longitude)
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Unlocated`,
        description: "Remote or online-only resource",
        location: null,
        latitude: null,
        longitude: null,
        expiresAt: null
      });

      const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          query: `
            query SearchResourcesProximity(
              $searchText: String!
              $latitude: BigFloat!
              $longitude: BigFloat!
              $favorLocalResources: Boolean
            ) {
              searchResources(
                searchText: $searchText
                latitude: $latitude
                longitude: $longitude
                favorLocalResources: $favorLocalResources
              ) {
                nodes {
                  id
                  title
                  distanceKm
                }
              }
            }
          `,
          variables: {
            searchText: prefix,
            latitude: 50.6072,
            longitude: 3.3889,
            favorLocalResources: true
          }
        })
      });

      expect(response.status).toBe(200);

      const payload = (await response.json()) as {
        data?: {
          searchResources: {
            nodes: Array<{
              id: string;
              title: string;
              distanceKm: string;
            }>;
          };
        };
        errors?: Array<{ message: string }>;
      };

      expect(payload.errors).toBeUndefined();

      const nodes = payload.data?.searchResources.nodes ?? [];
      expect(nodes).toHaveLength(2);
      
      // Located resource should come first
      expect(nodes[0]?.title).toBe(`${prefix} - Located`);
      expect(Number(nodes[0]?.distanceKm)).toBeLessThan(1);
      
      // Unlocated resource should come last, assigned to max distance (50 km default)
      expect(nodes[1]?.title).toBe(`${prefix} - Unlocated`);
      expect(Number(nodes[1]?.distanceKm)).toBe(50);
    });

    it("ranks unlocated resources at zero distance when favorLocalResources=false", async () => {
      const prefix = `US1 Proximity No Local ${Date.now()}`;
      const creator = await seedDemoAccount({
        identifier: `proximity-no-local-${Date.now()}@example.com`,
        displayName: "Proximity No Local Creator"
      });

      // Located resource
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Located`,
        description: "Located resource",
        location: "Tournai centre",
        latitude: 50.6072,
        longitude: 3.3889,
        expiresAt: null
      });

      // Unlocated resource
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Unlocated`,
        description: "Unlocated resource",
        location: null,
        latitude: null,
        longitude: null,
        expiresAt: null
      });

      const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          query: `
            query SearchResourcesNoLocal(
              $searchText: String!
              $latitude: BigFloat!
              $longitude: BigFloat!
              $favorLocalResources: Boolean
            ) {
              searchResources(
                searchText: $searchText
                latitude: $latitude
                longitude: $longitude
                favorLocalResources: $favorLocalResources
              ) {
                nodes {
                  title
                  distanceKm
                }
              }
            }
          `,
          variables: {
            searchText: prefix,
            latitude: 50.6072,
            longitude: 3.3889,
            favorLocalResources: false
          }
        })
      });

      expect(response.status).toBe(200);

      const payload = (await response.json()) as {
        data?: {
          searchResources: {
            nodes: Array<{
              title: string;
              distanceKm: string;
            }>;
          };
        };
        errors?: Array<{ message: string }>;
      };

      expect(payload.errors).toBeUndefined();

      const nodes = payload.data?.searchResources.nodes ?? [];
      
      expect(nodes).toHaveLength(2);
      expect(nodes[0]?.title).toBe(`${prefix} - Unlocated`);
      expect(Number(nodes[0]?.distanceKm)).toBe(0);
      expect(nodes[1]?.title).toBe(`${prefix} - Located`);
    });

    it("respects maxDistanceKm parameter and caps at system setting", async () => {
      const prefix = `US1 Proximity Distance Cap ${Date.now()}`;
      const creator = await seedDemoAccount({
        identifier: `proximity-distance-cap-${Date.now()}@example.com`,
        displayName: "Proximity Distance Cap Creator"
      });

      // Resource 10 km away (Tournai)
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Near 10km`,
        description: "Near resource",
        location: "Tournai centre",
        latitude: 50.6072,
        longitude: 3.3889,
        expiresAt: null
      });

      // Resource ~50 km away (Brussels area)
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Far 50km`,
        description: "Far resource",
        location: "Brussels",
        latitude: 50.85,
        longitude: 4.35,
        expiresAt: null
      });

      // Test with maxDistanceKm=30 (should exclude ~50km resource)
      const response = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          query: `
            query SearchResourcesDistanceCap(
              $searchText: String!
              $latitude: BigFloat!
              $longitude: BigFloat!
              $maxDistanceKm: BigFloat
            ) {
              searchResources(
                searchText: $searchText
                latitude: $latitude
                longitude: $longitude
                maxDistanceKm: $maxDistanceKm
              ) {
                nodes {
                  title
                  distanceKm
                }
              }
            }
          `,
          variables: {
            searchText: prefix,
            latitude: 50.6072,
            longitude: 3.3889,
            maxDistanceKm: 30
          }
        })
      });

      expect(response.status).toBe(200);

      const payload = (await response.json()) as {
        data?: {
          searchResources: {
            nodes: Array<{
              title: string;
              distanceKm: string;
            }>;
          };
        };
        errors?: Array<{ message: string }>;
      };

      expect(payload.errors).toBeUndefined();

      const nodes = payload.data?.searchResources.nodes ?? [];
      
      // Only the near resource should be included
      expect(nodes.length).toBe(1);
      expect(nodes[0]?.title).toBe(`${prefix} - Near 10km`);
      expect(Number(nodes[0]?.distanceKm)).toBeLessThan(30);
    });

    it("excludes unlocated resources when maxDistanceKm is below the configured fallback distance", async () => {
      const prefix = `US1 Proximity Combined ${Date.now()}`;
      const creator = await seedDemoAccount({
        identifier: `proximity-combined-${Date.now()}@example.com`,
        displayName: "Proximity Combined Creator"
      });

      // Close located resource
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Close Located`,
        description: "Close located",
        location: "Tournai centre",
        latitude: 50.6072,
        longitude: 3.3889,
        expiresAt: null
      });

      // Far located resource
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Far Located`,
        description: "Far located",
        location: "Brussels",
        latitude: 50.85,
        longitude: 4.35,
        expiresAt: null
      });

      // Unlocated resource
      await seedResource({
        creatorAccount: creator,
        title: `${prefix} - Unlocated`,
        description: "Unlocated",
        location: null,
        latitude: null,
        longitude: null,
        expiresAt: null
      });

      // With a 30 km max distance, the unlocated resource should no longer be
      // included just because favorLocalResources=true.
      const response30 = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          query: `
            query SearchResourcesCombined(
              $searchText: String!
              $latitude: BigFloat!
              $longitude: BigFloat!
              $favorLocalResources: Boolean
              $maxDistanceKm: BigFloat
            ) {
              searchResources(
                searchText: $searchText
                latitude: $latitude
                longitude: $longitude
                favorLocalResources: $favorLocalResources
                maxDistanceKm: $maxDistanceKm
              ) {
                nodes {
                  title
                  distanceKm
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
          searchResources: {
            nodes: Array<{
              title: string;
              distanceKm: string;
            }>;
          };
        };
        errors?: Array<{ message: string }>;
      };

      expect(payload30.errors).toBeUndefined();

      const nodes30 = payload30.data?.searchResources.nodes ?? [];
      const titles30 = nodes30.map(n => n.title);

      expect(titles30).toContain(`${prefix} - Close Located`);
      expect(titles30).not.toContain(`${prefix} - Unlocated`);
      expect(titles30).not.toContain(`${prefix} - Far Located`);

      const response50 = await fetch(`${TEST_BACKEND_URL}/graphql`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          query: `
            query SearchResourcesCombinedWide(
              $searchText: String!
              $latitude: BigFloat!
              $longitude: BigFloat!
              $favorLocalResources: Boolean
              $maxDistanceKm: BigFloat
            ) {
              searchResources(
                searchText: $searchText
                latitude: $latitude
                longitude: $longitude
                favorLocalResources: $favorLocalResources
                maxDistanceKm: $maxDistanceKm
              ) {
                nodes {
                  title
                  distanceKm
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
          searchResources: {
            nodes: Array<{
              title: string;
              distanceKm: string;
            }>;
          };
        };
        errors?: Array<{ message: string }>;
      };

      expect(payload50.errors).toBeUndefined();

      const nodes50 = payload50.data?.searchResources.nodes ?? [];
      const titles50 = nodes50.map(n => n.title);

      expect(titles50).toContain(`${prefix} - Close Located`);
      expect(titles50).toContain(`${prefix} - Unlocated`);
      expect(titles50).not.toContain(`${prefix} - Far Located`);
      expect(nodes50[0]?.title).toBe(`${prefix} - Close Located`);
      expect(nodes50[1]?.title).toBe(`${prefix} - Unlocated`);
      expect(Number(nodes50[1]?.distanceKm)).toBe(50);
    });
  });
});
