import { parse, print } from "graphql";
import { apolloClient } from "../../../src/services/graphql/client";
import { deleteNeedById } from "../../../src/services/graphql/needs";
import { deleteResourceById } from "../../../src/services/graphql/resources";
import {
  DELETE_NEED_BY_ID_MUTATION,
  DELETE_RESOURCE_BY_ID_MUTATION
} from "../../../src/services/graphql/operations";

jest.mock("../../../src/services/graphql/client", () => ({ apolloClient: { mutate: jest.fn(), query: jest.fn() } }));
jest.mock("../../../src/services/images", () => ({ uploadListingImages: jest.fn() }));

const id = "123e4567-e89b-42d3-a456-426614174000";
const otherId = "123e4567-e89b-42d3-a456-426614174001";
const mutate = jest.mocked(apolloClient.mutate);

beforeEach(() => jest.resetAllMocks());

describe.each([
  {
    kind: "need",
    deleteById: deleteNeedById,
    document: DELETE_NEED_BY_ID_MUTATION,
    operation: `mutation DeleteNeedById($id: UUID!) {
      updateNeedById(input: { id: $id, needPatch: { isActive: false } }) {
        need { id isActive }
      }
    }`,
    root: "updateNeedById",
    record: "need",
    resultId: "deletedNeedId"
  },
  {
    kind: "resource",
    deleteById: deleteResourceById,
    document: DELETE_RESOURCE_BY_ID_MUTATION,
    operation: `mutation DeleteResourceById($id: UUID!) {
      updateResourceById(input: { id: $id, resourcePatch: { isActive: false } }) {
        resource { id isActive }
      }
    }`,
    root: "updateResourceById",
    record: "resource",
    resultId: "deletedResourceId"
  }
])("$kind soft deletion", ({ deleteById, document, operation, root, record, resultId }) => {
  it("uses exactly the update mutation that sets isActive to false, not a hard delete", () => {
    expect(print(document)).toBe(print(parse(operation)));
  });

  it("sends the ID and succeeds only when the matching inactive record is returned", async () => {
    mutate.mockResolvedValue({ data: { [root]: { [record]: { id, isActive: false } } } });

    await expect(deleteById(id)).resolves.toEqual({ ok: true, [resultId]: id });
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ mutation: document, variables: { id } });
  });

  it.each([
    ["null data", null],
    ["missing mutation payload", {}],
    ["null mutation payload", { [root]: null }],
    ["null record", { [root]: { [record]: null } }],
    ["missing record", { [root]: {} }]
  ])("fails for %s", async (_label, data) => {
    mutate.mockResolvedValue({ data });

    await expect(deleteById(id)).resolves.toEqual({ ok: false, [resultId]: null });
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["different ID", { id: otherId, isActive: false }, otherId],
    ["active record", { id, isActive: true }, id],
    ["null active status", { id, isActive: null }, id],
    ["missing active status", { id }, id],
    ["missing ID", { isActive: false }, null]
  ])("fails for %s", async (_label, returned, returnedId) => {
    mutate.mockResolvedValue({ data: { [root]: { [record]: returned } } });

    await expect(deleteById(id)).resolves.toEqual({ ok: false, [resultId]: returnedId });
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("propagates mutation failures", async () => {
    const error = new Error("network error");
    mutate.mockRejectedValue(error);

    await expect(deleteById(id)).rejects.toBe(error);
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});

describe("resource ID validation", () => {
  it.each([
    "",
    "not-a-uuid",
    "123e4567-e89b-62d3-a456-426614174000",
    "123e4567-e89b-42d3-7456-426614174000",
    ` ${id} `
  ])("rejects invalid UUID %j without calling Apollo", async invalidId => {
    await expect(deleteResourceById(invalidId)).resolves.toEqual({ ok: false });
    expect(mutate).not.toHaveBeenCalled();
  });
});