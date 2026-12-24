import { print } from "graphql";
import { apolloClient } from "../../../src/services/graphql/client";
import { fetchPublicProfileWithState } from "../../../src/services/graphql/profile";
import { fetchPublicResourceWithState } from "../../../src/services/graphql/resources";

jest.mock("../../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn() } }));

const query = apolloClient.query as jest.Mock;
const account = { id: "account", displayName: "Private name", avatarUrl: null, bio: "Private bio", location: null, latitude: null, longitude: null, preferredLanguage: "en", profileLinks: [] };
const resource = { id: "resource", title: "Private resource", creatorAccountId: "owner", isActive: true, accountByCreatorAccountId: null };

beforeEach(() => query.mockReset());

it.each(["DELETED", null])("discards account data paired with %s", async state => {
  query.mockResolvedValue({ data: { publicAccountState: state, accountById: account } });
  await expect(fetchPublicProfileWithState("account")).resolves.toEqual({ state: state ?? "UNAVAILABLE", profile: null });
  const options = query.mock.calls[0]![0];
  expect(options.fetchPolicy).toBe("no-cache");
  expect(options.context.queryDeduplication).toBe(false);
  expect(print(options.query)).toContain("publicAccountState(pId: $id)");
});

it.each(["DELETED", "UNAVAILABLE"])("discards resource data paired with %s", async state => {
  query.mockResolvedValue({ data: { publicListingState: state, resourceById: resource } });
  await expect(fetchPublicResourceWithState("resource", null)).resolves.toEqual({ state, resource: null });
  expect(print(query.mock.calls[0]![0].query)).toContain('publicListingState(pKind: "resource", pId: $id)');
});

it("returns a deleted resource only to its authenticated owner using one uncached atomic query", async () => {
  const deleted = { ...resource, isActive: false };
  query.mockResolvedValue({ data: { publicListingState: "DELETED", resourceById: deleted } });
  const result = await fetchPublicResourceWithState("resource", "owner");
  expect(result.state).toBe("DELETED");
  expect(result.resource).toMatchObject({ id: "resource", creatorAccountId: "owner", isActive: false });
  expect(query).toHaveBeenCalledTimes(1);
  const options = query.mock.calls[0]![0];
  expect(options.variables).toEqual({ id: "resource" });
  expect(options.fetchPolicy).toBe("no-cache");
  expect(options.context.queryDeduplication).toBe(false);
  expect(print(options.query)).toContain('publicListingState(pKind: "resource", pId: $id)');
  expect(print(options.query)).toContain("resourceById(id: $id)");
  expect(print(options.query)).toContain("creatorAccountId");
});

it.each([null, "", "visitor"])("does not return deleted details to viewer %s", async viewer => {
  query.mockResolvedValue({ data: { publicListingState: "DELETED", resourceById: { ...resource, isActive: false } } });
  expect((await fetchPublicResourceWithState("resource", viewer)).resource).toBeNull();
});

it("never returns unavailable or mismatched resource data even to the owner", async () => {
  query.mockResolvedValueOnce({ data: { publicListingState: "UNAVAILABLE", resourceById: resource } })
    .mockResolvedValueOnce({ data: { publicListingState: "DELETED", resourceById: resource } })
    .mockResolvedValueOnce({ data: { publicListingState: "DELETED", resourceById: null } });
  expect((await fetchPublicResourceWithState("resource", "owner")).resource).toBeNull();
  expect((await fetchPublicResourceWithState("other", "owner")).resource).toBeNull();
  expect((await fetchPublicResourceWithState("resource", "owner")).resource).toBeNull();
});

it("returns server-permitted active expired details for the owner", async () => {
  query.mockResolvedValue({ data: { publicListingState: "ACTIVE", resourceById: { ...resource, expiresAt: "2000-01-01T00:00:00Z" } } });
  expect((await fetchPublicResourceWithState("resource", "owner")).resource).toMatchObject({ expiresAt: "2000-01-01T00:00:00Z" });
});

it.each([
  ["ACTIVE", false], ["ACTIVE", null], ["DELETED", true], ["DELETED", null]
])("fails closed when %s conflicts with resource isActive %s", async (state, isActive) => {
  query.mockResolvedValue({ data: { publicListingState: state, resourceById: { ...resource, isActive } } });
  expect((await fetchPublicResourceWithState("resource", "owner")).resource).toBeNull();
});

it("rejects missing, unknown or failed status responses and mismatched identities", async () => {
  query.mockResolvedValueOnce({ data: { accountById: account } })
    .mockResolvedValueOnce({ data: { publicListingState: "OTHER", resourceById: resource } })
    .mockRejectedValueOnce(new Error("status failed"))
    .mockResolvedValueOnce({ data: { publicAccountState: "ACTIVE", accountById: account } })
    .mockResolvedValueOnce({ data: { publicListingState: "ACTIVE", resourceById: resource } });
  await expect(fetchPublicProfileWithState("account")).rejects.toThrow();
  await expect(fetchPublicResourceWithState("resource", "owner")).rejects.toThrow();
  await expect(fetchPublicResourceWithState("resource", "owner")).rejects.toThrow();
  expect((await fetchPublicProfileWithState("other")).profile).toBeNull();
  expect((await fetchPublicResourceWithState("other", "owner")).resource).toBeNull();
});