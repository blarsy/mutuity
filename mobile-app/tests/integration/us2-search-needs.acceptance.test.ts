import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { Image } from "react-native";
import { PaperProvider } from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { SearchNeedsScreen } from "../../src/screens/needs/SearchNeedsScreen";
import { NeedIntensity } from "../../src/services/graphql/generated";
import type { NeedItem } from "../../src/services/graphql/needs";

import "../../src/i18n";

jest.mock("../../src/services/graphql/needs", () => ({
  claimNeedById: jest.fn(),
  fetchSearchNeeds: jest.fn()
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
    const screen = render(
      React.createElement(
        SafeAreaProvider,
        null,
        React.createElement(
          PaperProvider,
          null,
          React.createElement(SearchNeedsScreen, {
            needs: injectedNeeds,
            currentAccountId: "123e4567-e89b-12d3-a456-426614174000"
          })
        )
      )
    );

    expect(screen.getByPlaceholderText("Search needs")).toBeTruthy();
    expect(screen.getAllByText("Requested by Nora Ibrahim")).toHaveLength(2);
    expect(screen.getByTestId("need-card-need-sharing").findByType(Image)).toBeTruthy();

    fireEvent.changeText(screen.getByPlaceholderText("Search needs"), "child");
    expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();

    fireEvent.changeText(screen.getByLabelText("Max Tope amount"), "20");
    await waitFor(() => {
      expect(screen.queryByTestId("need-card-need-urgent")).toBeNull();
    });

    fireEvent.changeText(screen.getByPlaceholderText("Search needs"), "");
    fireEvent.press(screen.getByTestId("need-intensity-checkbox-sharing"));

    expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
    expect(screen.queryByTestId("need-card-need-urgent")).toBeNull();
  });

  it("filters by zero to many campaigns", async () => {
    const screen = render(
      React.createElement(
        SafeAreaProvider,
        null,
        React.createElement(
          PaperProvider,
          null,
          React.createElement(SearchNeedsScreen, {
            needs: injectedNeeds,
            currentAccountId: "123e4567-e89b-12d3-a456-426614174000"
          })
        )
      )
    );

    expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
    expect(screen.getByTestId("need-card-need-urgent")).toBeTruthy();

    fireEvent.press(screen.getByTestId("needs-campaign-filter-button"));
    await waitFor(() => expect(screen.getByText("Education")).toBeTruthy());
    fireEvent.press(screen.getByText("Education"));

    await waitFor(() => {
      expect(screen.getByTestId("need-card-need-sharing")).toBeTruthy();
      expect(screen.queryByTestId("need-card-need-urgent")).toBeNull();
    });

    fireEvent.press(screen.getByText("Mobility"));

    await waitFor(() => {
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
