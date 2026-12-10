import { print } from "graphql";
import { fetchListingCampaign } from "../../../src/services/graphql/listingCampaign";
import { apolloClient } from "../../../src/services/graphql/client";

jest.mock("../../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn() } }));

const query = apolloClient.query as jest.Mock;
const now = Date.parse("2026-06-01T12:00:00Z");
const campaign = { id: "campaign-1", title: "Community garden", startAt: "2026-06-01T12:00:00Z", endAt: "2026-06-02T12:00:00Z" };

beforeEach(() => {
  jest.spyOn(Date, "now").mockReturnValue(now);
  query.mockReset();
});
afterEach(() => jest.restoreAllMocks());

it.each(["need", "resource"] as const)("finds an ongoing public %s link", async (kind) => {
  query.mockResolvedValue({ data: {
    allCampaigns: { nodes: [campaign] },
    publicCampaignNeedLinks: { nodes: [{ campaignId: campaign.id, needId: "listing" }] },
    publicCampaignResourceLinks: { nodes: [{ campaignId: campaign.id, resourceId: "listing" }] }
  } });
  await expect(fetchListingCampaign(kind, "listing")).resolves.toEqual(campaign);
  expect(query.mock.calls[0][0].fetchPolicy).toBe("network-only");
  expect(print(query.mock.calls[0][0].query)).toContain("moderationStatus: APPROVED");
  await expect(fetchListingCampaign(kind, "another-listing")).resolves.toBeNull();
});

it.each([
  ["upcoming", "2026-06-01T12:00:01Z", "2026-06-02T12:00:00Z"],
  ["ended", "2026-05-01T12:00:00Z", "2026-06-01T12:00:00Z"],
  ["invalid", "invalid", "2026-06-02T12:00:00Z"]
])("hides %s campaigns", async (_, startAt, endAt) => {
  query.mockResolvedValue({ data: {
    allCampaigns: { nodes: [{ ...campaign, startAt, endAt }] },
    publicCampaignNeedLinks: { nodes: [{ campaignId: campaign.id, needId: "listing" }] },
    publicCampaignResourceLinks: { nodes: [] }
  } });
  await expect(fetchListingCampaign("need", "listing")).resolves.toBeNull();
});

it("does not reveal a campaign without an accepted public link", async () => {
  query.mockResolvedValue({ data: { allCampaigns: { nodes: [campaign] }, publicCampaignNeedLinks: { nodes: [] } } });
  await expect(fetchListingCampaign("need", "listing")).resolves.toBeNull();
});