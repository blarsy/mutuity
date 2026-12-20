import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

import { MyResourcesScreen } from "../../src/screens/resources/MyResourcesScreen";
import { EdgeSwipeBack } from "../../src/components/primitives/EdgeSwipeBack";
import { deleteResourceById, type MyResourceItem } from "../../src/services/graphql/resources";

jest.mock("../../src/services/graphql/resources", () => ({
  ...jest.requireActual("../../src/services/graphql/resources"),
  deleteResourceById: jest.fn()
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? _key
  })
}));

const sampleResources: MyResourceItem[] = [
  {
    id: "res-001",
    title: "Community bike repair stand",
    description: "Compact stand with full basic tool kit available on weekends.",
    defaultTokenAmount: 22,
    imageUrls: [],
    isActive: true,
    isProduct: true,
    isService: false,
    canBeTakenAway: true,
    canBeDelivered: false,
    canBeExchanged: true,
    canBeGifted: true,
    location: {
      label: "12 Rue des Fleurs, Lyon"
    },
    expiresAt: null,
    updatedAt: "2026-07-10T12:30:00.000Z",
    categoryCodes: [1, 2]
  }
];

const renderWithPaper = (ui: React.ReactElement) => render(ui, { wrapper: PaperProvider });

describe("MyResourcesScreen", () => {
  it("reports a failed delete and keeps the resource available", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("private server response");
    jest.mocked(deleteResourceById).mockRejectedValueOnce(error);
    const screen = renderWithPaper(
      <MyResourcesScreen creatorAccountId="owner" onAddResource={jest.fn()} onEditResource={jest.fn()} injectedResources={sampleResources} />
    );
    fireEvent.press(screen.getByLabelText("Delete Resource"), { stopPropagation: jest.fn() });
    const dialog = await screen.findByText("Delete resource?");
    expect(dialog).toBeTruthy();
    fireEvent.press(screen.getByText("Delete Resource"));
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith("[mobile:error]", "resource-delete-failed", error));
    expect(screen.getByText("We could not delete this resource.")).toBeTruthy();
    expect(screen.getByText("Community bike repair stand")).toBeTruthy();
    consoleError.mockRestore();
  });
  it("keeps the section open while its delete dialog is visible", async () => {
    const onBack = jest.fn();
    const screen = renderWithPaper(
      <EdgeSwipeBack onBack={onBack}>
        <MyResourcesScreen creatorAccountId="owner" onAddResource={() => undefined} onEditResource={() => undefined} injectedResources={sampleResources} onBackToHub={onBack} />
      </EdgeSwipeBack>
    );
    const swipe = () => act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
      { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
    ]));
    fireEvent.press(screen.getByLabelText("Delete Resource"), { stopPropagation: jest.fn() });
    expect(await screen.findByText("Delete resource?")).toBeTruthy();
    swipe();
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText("Cancel"));
    await waitFor(() => expect(getByGestureTestId("edge-swipe-back").config.enabled).toBe(true));
    swipe();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("renders injected resources instead of showing a loading state", () => {
    const { queryByText, getByText } = renderWithPaper(
      <MyResourcesScreen
        creatorAccountId="00000000-0000-0000-0000-000000000111"
        onAddResource={() => undefined}
        onEditResource={() => undefined}
        injectedResources={sampleResources}
      />
    );

    expect(queryByText("Loading...")).toBeNull();
    expect(getByText("Community bike repair stand")).toBeTruthy();
  });

  it("still shows loading when injectedLoading is explicitly true", () => {
    const { getByText } = renderWithPaper(
      <MyResourcesScreen
        creatorAccountId="00000000-0000-0000-0000-000000000111"
        onAddResource={() => undefined}
        onEditResource={() => undefined}
        injectedResources={sampleResources}
        injectedLoading={true}
      />
    );

    expect(getByText("Loading...")).toBeTruthy();
  });

  it("opens the selected resource for editing when its card is pressed", () => {
    const onEditResource = jest.fn();
    const screen = renderWithPaper(
      <MyResourcesScreen
        creatorAccountId="00000000-0000-0000-0000-000000000111"
        onAddResource={() => undefined}
        onEditResource={onEditResource}
        injectedResources={sampleResources}
      />
    );

    fireEvent.press(screen.getByTestId("my-resource-card-res-001"));

    expect(onEditResource).toHaveBeenCalledWith(sampleResources[0]);
  });
});
