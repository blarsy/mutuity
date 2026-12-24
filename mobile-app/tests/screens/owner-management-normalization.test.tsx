import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { MyNeedsScreen } from "../../src/screens/needs/MyNeedsScreen";
import { MyResourcesScreen } from "../../src/screens/resources/MyResourcesScreen";
import { apolloClient } from "../../src/services/graphql/client";

jest.mock("../../src/assets/img/TOKENS.svg", () => () => null);
jest.mock("../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn(), mutate: jest.fn() } }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key })
}));

const id = "11111111-1111-4111-8111-111111111111";

describe.each(["need", "resource"] as const)("owner %s actual normalization", kind => {
  beforeEach(() => jest.clearAllMocks());

  it("routes an active card to edit and the reloaded inactive card to detail", async () => {
    let active = true;
    const root = kind === "need" ? "allNeeds" : "allResources";
    const listing = () => ({
      id, title: "Owner listing", creatorAccountId: "owner", isActive: active,
      resourceCategoryAssignmentsByResourceId: { nodes: [] }
    });
    jest.mocked(apolloClient.query).mockImplementation(async () => ({
      data: { [root]: { nodes: [listing()], pageInfo: { hasNextPage: false, endCursor: null } } }
    }) as never);
    jest.mocked(apolloClient.mutate).mockImplementation(async () => {
      active = false;
      return { data: { [kind === "need" ? "updateNeedById" : "updateResourceById"]: { [kind]: { id, isActive: false } } } } as never;
    });
    const edit = jest.fn();
    const open = jest.fn();
    const element = () => <PaperProvider>{kind === "need"
      ? <MyNeedsScreen creatorAccountId="owner" onAddNeed={jest.fn()} onEditNeed={edit} onOpenNeed={open} />
      : <MyResourcesScreen creatorAccountId="owner" onAddResource={jest.fn()} onEditResource={edit} onOpenResource={open} />}</PaperProvider>;
    const screen = render(element());
    await screen.findByText("Owner listing");
    fireEvent.press(screen.getByTestId(`my-${kind}-card-${id}`));
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ id, isActive: true }));
    const deleteLabel = kind === "need" ? "Delete need" : "Delete Resource";
    fireEvent.press(screen.getByLabelText(deleteLabel), { stopPropagation: jest.fn() });
    await screen.findByText(kind === "need" ? "Delete need?" : "Delete resource?");
    fireEvent.press(screen.getByText(deleteLabel));
    await screen.findByText("This listing has been deleted.");
    screen.unmount();

    const reloaded = render(element());
    await reloaded.findByText("This listing has been deleted.");
    expect(reloaded.queryByLabelText(deleteLabel)).toBeNull();
    fireEvent.press(reloaded.getByTestId(`my-${kind}-card-${id}`));
    expect(open).toHaveBeenCalledWith(id);
    expect(edit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(apolloClient.query).toHaveBeenCalledTimes(2));
    expect(apolloClient.mutate).toHaveBeenCalledTimes(1);
  });
});