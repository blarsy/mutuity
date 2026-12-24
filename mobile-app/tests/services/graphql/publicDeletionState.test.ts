import { print } from "graphql";
import { apolloClient } from "../../../src/services/graphql/client";
import { fetchPublicAccountState, fetchPublicListingState } from "../../../src/services/graphql/publicDeletionState";

jest.mock("../../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn() } }));

const query = apolloClient.query as jest.Mock;

beforeEach(() => query.mockReset());

it.each(["resource", "need"] as const)("requests the public %s listing state without caching", async (kind) => {
  query.mockResolvedValue({ data: { publicListingState: "DELETED" } });
  await expect(fetchPublicListingState(kind, "listing-id")).resolves.toBe("DELETED");
  const options = query.mock.calls[0]![0];
  expect(options.variables).toEqual({ kind, id: "listing-id" });
  expect(options.fetchPolicy).toBe("no-cache");
  expect(print(options.query)).toContain("publicListingState(pKind: $kind, pId: $id)");
});

it.each([null, "OTHER", "DELETED"])("returns account state %s without caching", async (state) => {
  query.mockResolvedValue({ data: { publicAccountState: state } });
  await expect(fetchPublicAccountState("account-id")).resolves.toBe(state);
  const options = query.mock.calls[0]![0];
  expect(options.variables).toEqual({ id: "account-id" });
  expect(options.fetchPolicy).toBe("no-cache");
  expect(print(options.query)).toContain("publicAccountState(pId: $id)");
});

it("does not silently treat an invalid response or transport error as an available state", async () => {
  query.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(new Error("offline"));
  await expect(fetchPublicAccountState("id")).rejects.toThrow("Account state unavailable");
  await expect(fetchPublicListingState("need", "id")).rejects.toThrow("offline");
});