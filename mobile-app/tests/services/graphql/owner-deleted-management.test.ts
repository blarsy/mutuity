import { print } from "graphql";
import { apolloClient } from "../../../src/services/graphql/client";
import { fetchMyNeeds } from "../../../src/services/graphql/needs";
import { fetchMyResources } from "../../../src/services/graphql/resources";

jest.mock("../../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn() } }));

describe.each(["need", "resource"] as const)("owner %s query", kind => {
  it("fetches inactive entries on later pages with an owner-scoped query", async () => {
    const root = kind === "need" ? "allNeeds" : "allResources";
    const query = jest.mocked(apolloClient.query);
    query.mockReset()
      .mockResolvedValueOnce({ data: { [root]: { nodes: [{ id: "active", title: "Active", isActive: true, resourceCategoryAssignmentsByResourceId: { nodes: [] } }], pageInfo: { hasNextPage: true, endCursor: "cursor-1" } } } } as never)
      .mockResolvedValueOnce({ data: { [root]: { nodes: [{ id: "deleted", title: "Deleted", isActive: false, resourceCategoryAssignmentsByResourceId: { nodes: [] } }], pageInfo: { hasNextPage: false, endCursor: null } } } } as never);
    const items = kind === "need" ? await fetchMyNeeds("owner") : await fetchMyResources({ creatorAccountId: "owner" });
    expect(items).toEqual(expect.arrayContaining([expect.objectContaining({ id: "active", isActive: true })]));
    expect(items).toEqual(expect.arrayContaining([expect.objectContaining({ id: "deleted", isActive: false })]));
    const first = query.mock.calls[0]![0];
    expect(print(first.query)).toContain("creatorAccountId: $creatorAccountId");
    expect(print(first.query)).not.toContain("isActive: true");
    expect(print(first.query)).toContain("isActive");
    expect(first.variables).toMatchObject({ creatorAccountId: "owner" });
    expect(query.mock.calls[1]![0].variables).toMatchObject({ creatorAccountId: "owner", after: "cursor-1" });
  });

  it("rejects a repeated cursor rather than looping forever", async () => {
    const root = kind === "need" ? "allNeeds" : "allResources";
    jest.mocked(apolloClient.query).mockReset().mockResolvedValue({ data: { [root]: { nodes: [], pageInfo: { hasNextPage: true, endCursor: "same" } } } } as never);
    await expect(kind === "need" ? fetchMyNeeds("owner") : fetchMyResources({ creatorAccountId: "owner" })).rejects.toThrow("cursor");
  });
});