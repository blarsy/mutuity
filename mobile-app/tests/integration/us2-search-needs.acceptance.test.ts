import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { Image } from "react-native";
import { PaperProvider } from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { SearchNeedsScreen } from "../../src/screens/needs/SearchNeedsScreen";
import { NeedIntensity } from "../../src/services/graphql/generated";
import { fetchSearchNeeds, type NeedItem } from "../../src/services/graphql/needs";

import "../../src/i18n";

jest.mock("../../src/services/graphql/needs", () => ({
  claimNeedById: jest.fn(),
  fetchSearchNeeds: jest.fn()
}));

jest.mock("../../src/services/graphql/profile", () => ({
  fetchMyProfile: jest.fn().mockResolvedValue(null)
}));

jest.mock("../../src/services/graphql/campaigns", () => ({
  fetchLinkableCampaigns: jest.fn().mockResolvedValue([
    { id: "campaign-education", title: "Education" },
    { id: "campaign-mobility", title: "Mobility" }
  ])
}));

const injectedNeeds: NeedItem[] = [
  {
    id: "need-sharing",
    title: "Library desk lamp",
    description: "Need a lamp for evening study",
    proposedTokenAmount: 10,
    intensity: NeedIntensity.Sharing,
    distanceKm: 2.5,
    located: true,
    campaignId: "campaign-education",
    createdAt: "2026-07-24T12:00:00.000Z",
    creatorAccountId: "00000000-0000-0000-0000-000000000001",
    creatorDisplayName: "Nora Ibrahim",
    imageUrls: ["https://example.com/lamp.jpg"],
    claimCount: 0,
    isClaimedByCurrentAccount: false
  },
  {
    id: "need-urgent",
    title: "Urgent child seat",
    description: "Need today for carpool",
    proposedTokenAmount: 40,
    intensity: NeedIntensity.Commitment,
    distanceKm: 8.0,
    located: true,
    campaignId: "campaign-mobility",
    createdAt: "2026-07-25T12:00:00.000Z",
    creatorAccountId: "00000000-0000-0000-0000-000000000001",
    creatorDisplayName: "Nora Ibrahim",
    imageUrls: [],
    claimCount: 0,
    isClaimedByCurrentAccount: false
  }
];

describe("US2 search needs acceptance", () => {
  beforeEach(() => {
    jest.mocked(fetchSearchNeeds).mockReset().mockResolvedValue(injectedNeeds);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("opens a found need", () => {
    const onOpenNeed = jest.fn();
    const screen = render(
      React.createElement(
        SafeAreaProvider,
        null,
        React.createElement(
          PaperProvider,
          null,
          React.createElement(SearchNeedsScreen, {
            needs: injectedNeeds,
            campaignOptions: [],
            currentAccountId: "123e4567-e89b-12d3-a456-426614174000",
            onOpenNeed
          })
        )
      )
    );

    fireEvent.press(screen.getByTestId("need-card-need-sharing"));

    expect(onOpenNeed).toHaveBeenCalledWith(injectedNeeds[0]);
  });

  it("search needs with filters", async () => {
    jest.useFakeTimers();
    jest.mocked(fetchSearchNeeds)
      .mockResolvedValueOnce(injectedNeeds)
      .mockResolvedValueOnce([injectedNeeds[1]!])
      .mockResolvedValueOnce(injectedNeeds)
      .mockResolvedValueOnce([injectedNeeds[0]!]);

    const screen = render(
      React.createElement(
        SafeAreaProvider,
        null,
        React.createElement(
          PaperProvider,
          null,
          React.createElement(SearchNeedsScreen, {
            campaignOptions: [],
            currentAccountId: "123e4567-e89b-12d3-a456-426614174000"
          })
        )
      )
    );

    expect(screen.getByPlaceholderText("Search needs")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText("Requested by Nora Ibrahim")).toHaveLength(2));
    expect(await screen.getByTestId("need-card-need-sharing").findByType(Image)).toBeTruthy();

    fireEvent.changeText(screen.getByPlaceholderText("Search needs"), "child");
    await act(async () => { jest.advanceTimersByTime(500); });
    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ searchTerm: "child" }));
      expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();
      expect(screen.queryByTestId("need-card-need-sharing")).toBeNull();
    });

    expect(screen.queryByLabelText("Max Tope amount")).toBeNull();

    fireEvent.changeText(screen.getByPlaceholderText("Search needs"), "");
  await act(async () => { jest.advanceTimersByTime(500); });
    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ searchTerm: "" }));
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId("needs-intensity-filter-button"));
    fireEvent.press(screen.getByTestId("need-intensity-checkbox-sharing"));
    await act(async () => { jest.advanceTimersByTime(500); });

    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ intensities: [NeedIntensity.Sharing] }));
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.queryByTestId("need-card-need-urgent")).toBeNull();
    });
  });

  it("filters by zero to many campaigns", async () => {
    jest.useFakeTimers();
    jest.mocked(fetchSearchNeeds)
      .mockResolvedValueOnce(injectedNeeds)
      .mockResolvedValueOnce([injectedNeeds[0]!])
      .mockResolvedValueOnce(injectedNeeds)
      .mockResolvedValueOnce([injectedNeeds[1]!])
      .mockResolvedValueOnce(injectedNeeds);

    const screen = render(
      React.createElement(
        SafeAreaProvider,
        null,
        React.createElement(
          PaperProvider,
          null,
          React.createElement(SearchNeedsScreen, {
            currentAccountId: "123e4567-e89b-12d3-a456-426614174000"
          })
        )
      )
    );

    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: [] }));
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId("needs-campaign-filter-button"));
    await waitFor(() => expect(screen.getByText("Education")).toBeTruthy());
    const dialog = within(screen.getByTestId("needs-campaign-filter-dialog"));
    fireEvent.press(dialog.getByText("Education"));
    await act(async () => { jest.advanceTimersByTime(500); });

    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["campaign-education"] }));
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.queryByTestId("need-card-need-urgent")).toBeNull();
    });

    fireEvent.press(dialog.getByText("Mobility"));
    await act(async () => { jest.advanceTimersByTime(500); });

    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["campaign-education", "campaign-mobility"] }));
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();
    });

    fireEvent.press(dialog.getByText("Education"));
    await act(async () => { jest.advanceTimersByTime(500); });
    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["campaign-mobility"] }));
      expect(screen.queryByTestId("need-card-need-sharing")).toBeNull();
      expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();
    });

    fireEvent.press(dialog.getByText("Mobility"));
    await act(async () => { jest.advanceTimersByTime(500); });
    await waitFor(() => {
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: [] }));
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();
    });
  });

  it("opens the shared proximity dialog from its radius/address summary", () => {
    const screen = render(
      React.createElement(
        SafeAreaProvider,
        null,
        React.createElement(
          PaperProvider,
          null,
          React.createElement(SearchNeedsScreen, {
            needs: injectedNeeds,
            campaignOptions: [],
            currentAccountId: "123e4567-e89b-12d3-a456-426614174000"
          })
        )
      )
    );

    expect(screen.getByText(/50 km around/)).toBeTruthy();
    expect(screen.queryByLabelText("Exclude unlocated needs")).toBeNull();
    fireEvent.press(screen.getByTestId("proximity-selector"));
    expect(screen.getByTestId("proximity-distance-slider")).toBeTruthy();
    expect(screen.getByLabelText("Exclude unlocated needs")).toBeTruthy();
    expect(screen.getByPlaceholderText("Enter a location")).toBeTruthy();
    fireEvent.press(screen.getByText("Cancel"));
    expect(screen.queryByTestId("proximity-distance-slider")).toBeNull();
  });
});
