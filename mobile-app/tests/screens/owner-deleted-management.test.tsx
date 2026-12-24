import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { MyNeedsScreen } from "../../src/screens/needs/MyNeedsScreen";
import { MyResourcesScreen } from "../../src/screens/resources/MyResourcesScreen";
import { deleteNeedById, fetchMyNeeds } from "../../src/services/graphql/needs";
import { deleteResourceById, fetchMyResources } from "../../src/services/graphql/resources";
import { apolloClient } from "../../src/services/graphql/client";

jest.mock("../../src/assets/img/TOKENS.svg", () => () => null);
jest.mock("../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn(), mutate: jest.fn() } }));
jest.mock("../../src/services/graphql/needs", () => ({ fetchMyNeeds: jest.fn(), deleteNeedById: jest.fn() }));
jest.mock("../../src/services/graphql/resources", () => ({ fetchMyResources: jest.fn(), deleteResourceById: jest.fn() }));
jest.mock("react-i18next", () => {
  const t = (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key;
  return { useTranslation: () => ({ t }) };
});

const need = { id: "need-1", title: "Need one", isActive: true, description: "", proposedTokenAmount: null, createdAt: null, creatorAccountId: "owner", claimCount: 0, isClaimedByCurrentAccount: false, distanceKm: 0, located: false };
const resource = { id: "resource-1", title: "Resource one", isActive: true, description: "", imageUrls: [], defaultTokenAmount: null, updatedAt: null, expiresAt: null, categoryCodes: [] };

describe.each(["need", "resource"] as const)("mobile owner %s", kind => {
  it("keeps a just-deleted card and opens detail, including after reload", async () => {
    const item = kind === "need" ? need : resource;
    const fetch = jest.mocked(kind === "need" ? fetchMyNeeds : fetchMyResources);
    const remove = jest.mocked(kind === "need" ? deleteNeedById : deleteResourceById);
    fetch.mockResolvedValueOnce([item] as never).mockResolvedValue([{ ...item, isActive: false }] as never);
    remove.mockResolvedValue({ ok: true } as never);
    const open = jest.fn();
    const edit = jest.fn();
    const element = (refreshToken: number) => kind === "need"
      ? <MyNeedsScreen creatorAccountId="owner" refreshToken={refreshToken} onAddNeed={jest.fn()} onEditNeed={edit} onOpenNeed={open} />
      : <MyResourcesScreen creatorAccountId="owner" refreshToken={refreshToken} onAddResource={jest.fn()} onEditResource={edit} onOpenResource={open} />;
    const screen = render(<PaperProvider>{element(0)}</PaperProvider>);
    await screen.findByText(item.title);
    fireEvent.press(screen.getByTestId(`my-${kind}-card-${item.id}`));
    expect(edit).toHaveBeenCalledTimes(1);
    const deleteLabel = kind === "need" ? "Delete need" : "Delete Resource";
    fireEvent.press(screen.getByLabelText(deleteLabel), { stopPropagation: jest.fn() });
    await screen.findByText(kind === "need" ? "Delete need?" : "Delete resource?");
    fireEvent.press(screen.getByText(deleteLabel));
    await screen.findByText("This listing has been deleted.");
    expect(screen.queryByLabelText(deleteLabel)).toBeNull();
    fireEvent.press(screen.getByTestId(`my-${kind}-card-${item.id}`));
    expect(open).toHaveBeenCalledWith(item.id);
    screen.rerender(<PaperProvider>{element(1)}</PaperProvider>);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await screen.findByText("This listing has been deleted.");
    expect(screen.queryByLabelText(deleteLabel)).toBeNull();
    fireEvent.press(screen.getByTestId(`my-${kind}-card-${item.id}`));
    expect(open).toHaveBeenCalledTimes(2);
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it("routes a normalized active card to edit and a freshly reloaded inactive card to detail", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    let active = true;
    const root = kind === "need" ? "allNeeds" : "allResources";
    jest.mocked(apolloClient.query).mockImplementation(async () => ({ data: { [root]: {
      nodes: [{ id, title: "Owner listing", creatorAccountId: "owner", isActive: active,
        resourceCategoryAssignmentsByResourceId: { nodes: [] } }],
      pageInfo: { hasNextPage: false, endCursor: null }
    } } }) as never);
    jest.mocked(apolloClient.mutate).mockImplementation(async () => {
      active = false;
      return { data: { [kind === "need" ? "updateNeedById" : "updateResourceById"]: { [kind]: { id, isActive: false } } } } as never;
    });
    const realNeeds = jest.requireActual<typeof import("../../src/services/graphql/needs")>("../../src/services/graphql/needs");
    const realResources = jest.requireActual<typeof import("../../src/services/graphql/resources")>("../../src/services/graphql/resources");
    if (kind === "need") {
      jest.mocked(fetchMyNeeds).mockImplementation(realNeeds.fetchMyNeeds);
      jest.mocked(deleteNeedById).mockImplementation(realNeeds.deleteNeedById);
    } else {
      jest.mocked(fetchMyResources).mockImplementation(realResources.fetchMyResources);
      jest.mocked(deleteResourceById).mockImplementation(realResources.deleteResourceById);
    }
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
    reloaded.unmount();
  });
});