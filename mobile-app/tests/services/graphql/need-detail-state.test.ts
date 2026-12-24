import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { Kind, print } from "graphql";
import { apolloClient } from "../../../src/services/graphql/client";
import { fetchNeedById } from "../../../src/services/graphql/needs";

jest.mock("../../../src/services/graphql/client", () => {
  const { ApolloClient, ApolloLink, InMemoryCache } = require("@apollo/client");
  return { apolloClient: new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.empty() }) };
});

const client = apolloClient as ApolloClient;
const row = {
  __typename: "Need", id: "need-1", title: "Private need", creatorAccountId: "owner",
  isActive: true, accountByCreatorAccountId: { __typename: "Account", displayName: "Owner", avatarUrl: null },
  needClaimsByNeedId: { __typename: "NeedClaimsConnection", nodes: [] }
};

type Pending = { operation: ApolloLink.Operation; next: (value: ApolloLink.Result) => void; fail: (error: Error) => void };
let pending: Pending[];

beforeEach(async () => {
  pending = [];
  await client.clearStore();
  client.setLink(new ApolloLink(operation => new Observable(observer => {
    pending.push({ operation, next: value => { observer.next(value); observer.complete(); }, fail: error => observer.error(error) });
  })));
});

async function respond(state: unknown, need: unknown, viewer: string | null = null) {
  const result = fetchNeedById("need-1", viewer);
  expect(pending).toHaveLength(1);
  pending[0]!.next({ data: { publicListingState: state, needById: need } });
  return result;
}

it("sends both fields in one operation and normalizes an active response without writing to cache", async () => {
  const result = fetchNeedById("need-1", "viewer");
  expect(pending).toHaveLength(1);
  const { operation } = pending[0]!;
  const definitions = operation.query.definitions.filter(d => d.kind === Kind.OPERATION_DEFINITION);
  expect(definitions).toHaveLength(1);
  expect(print(operation.query)).toContain('publicListingState(pKind: "need", pId: $id)');
  expect(print(operation.query)).toContain("needById(id: $id)");
  expect(operation.variables).toEqual({ id: "need-1" });
  pending[0]!.next({ data: { publicListingState: "ACTIVE", needById: row } });
  expect(await result).toMatchObject({ id: "need-1", title: "Private need", creatorAccountId: "owner", isActive: true });
  expect(client.cache.extract()).toEqual({});
});

it.each([null, "viewer", "admin", "owner"])("hides an unavailable creator's raw row from viewer %s", async viewer => {
  expect(await respond("UNAVAILABLE", row, viewer)).toBeNull();
});

it.each([null, "viewer", "admin"])("hides a deleted raw row from nonowner %s", async viewer => {
  expect(await respond("DELETED", { ...row, isActive: false }, viewer)).toBeNull();
});

it("allows only the matching owner to see an inactive deleted need", async () => {
  expect(await respond("DELETED", { ...row, isActive: false }, "owner"))
    .toMatchObject({ id: "need-1", isActive: false, creatorAccountId: "owner" });
});

it.each([
  ["ACTIVE", { ...row, isActive: false }, "owner"],
  ["ACTIVE", { ...row, isActive: null }, "owner"],
  ["DELETED", row, "owner"],
  ["DELETED", { ...row, isActive: null }, "owner"],
  ["ACTIVE", { ...row, id: "other" }, "owner"],
  ["DELETED", { ...row, id: "other", isActive: false }, "owner"],
  ["ACTIVE", { ...row, creatorAccountId: null }, "owner"],
  ["ACTIVE", null, "owner"]
])("fails closed for stale or incomplete %s data", async (state, need, viewer) => {
  expect(await respond(state, need, viewer)).toBeNull();
});

it.each([null, "", "UNKNOWN", undefined])("rejects invalid public state %s", async state => {
  await expect(respond(state, row, "owner")).rejects.toThrow("Public state unavailable");
});

it("propagates GraphQL errors even when partial raw data is returned", async () => {
  const result = fetchNeedById("need-1", "admin");
  pending[0]!.next({ data: { publicListingState: "ACTIVE", needById: row }, errors: [{ message: "state failed" }] });
  await expect(result).rejects.toThrow("state failed");
});

it("does not reuse cached or in-flight results across a viewer and state change", async () => {
  const first = fetchNeedById("need-1", "owner");
  const second = fetchNeedById("need-1", "admin");
  expect(pending).toHaveLength(2);
  pending[1]!.next({ data: { publicListingState: "UNAVAILABLE", needById: row } });
  expect(await second).toBeNull();
  pending[0]!.next({ data: { publicListingState: "ACTIVE", needById: row } });
  expect(await first).toMatchObject({ title: "Private need" });
  const third = fetchNeedById("need-1", "admin");
  expect(pending).toHaveLength(3);
  pending[2]!.next({ data: { publicListingState: "DELETED", needById: { ...row, isActive: false } } });
  expect(await third).toBeNull();
});