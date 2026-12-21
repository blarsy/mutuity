import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Image } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";

import { NeedDetailScreen } from "../../src/screens/needs/NeedDetailScreen";
import { ListingAuthContext } from "../../src/components/ListingAuthPrompt";
import { NeedClaimStatus, NeedIntensity } from "../../src/services/graphql/generated";
import type { NeedDetailItem } from "../../src/services/graphql/needs";
import { fetchListingCampaign } from "../../src/services/graphql/listingCampaign";
import frCommon from "../../src/i18n/locales/fr/common.json";
import frUs2 from "../../src/i18n/locales/fr/us2.json";

import "../../src/i18n";

const mockClaimNeedById = jest.fn();

jest.mock("../../src/services/graphql/needs", () => ({
  ...jest.requireActual("../../src/services/graphql/needs"),
  claimNeedById: (...args: unknown[]) => mockClaimNeedById(...args)
}));

jest.mock("../../src/components/TokenAmount", () => ({
  TokenAmount: () => null
}));

jest.mock("../../src/assets/img/CHAT.svg", () => () => null);
jest.mock("../../src/assets/img/CROSS.svg", () => () => null);
jest.mock("../../src/assets/img/campaign.svg", () => () => null);
jest.mock("../../src/services/graphql/listingCampaign", () => ({ fetchListingCampaign: jest.fn() }));
jest.mock("../../src/screens/campaigns/CampaignPublicInfoScreen", () => ({
  CampaignPublicInfoScreen: ({ campaignId, onBack }: { campaignId: string; onBack: () => void }) =>
    require("react").createElement(require("react-native").Text, { onPress: onBack }, `Campaign page: ${campaignId}`)
}));

const need: NeedDetailItem = {
  id: "need-1",
  title: "Help moving a cabinet",
  description: "Two people are needed on Saturday.",
  imageUrls: [],
  location: { label: "Central district" },
  proposedTokenAmount: 120,
  intensity: NeedIntensity.Sharing,
  distanceKm: 4.2,
  located: true,
  objectRequired: false,
  competenceRequired: false,
  toolingRequired: false,
  multiplePeopleRequired: true,
  requiredPeopleCount: 2,
  createdAt: "2026-09-01T10:00:00.000Z",
  expiresAt: null,
  creatorAccountId: "account-1",
  creatorDisplayName: "Alex Morgan",
  creatorAvatarUrl: null,
  ownClaim: null,
  claimCount: 0,
  isClaimedByCurrentAccount: false
};

describe("NeedDetailScreen", () => {
  beforeEach(() => {
    mockClaimNeedById.mockReset();
    (fetchListingCampaign as jest.Mock).mockReset().mockResolvedValue(null);
  });

  it("places the public campaign badge between expiration and description and opens it", async () => {
    (fetchListingCampaign as jest.Mock).mockResolvedValue({ id: "campaign-1", title: "Community garden", startAt: "2000-01-01T00:00:00Z", endAt: "2100-01-01T00:00:00Z" });
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} /></PaperProvider></SafeAreaProvider>);
    await screen.findByText("Community garden");
    expect(fetchListingCampaign).toHaveBeenCalledWith("need", need.id);
    const content = JSON.stringify(screen.toJSON());
    expect(content.indexOf("Expiration")).toBeLessThan(content.indexOf("Takes part in campaign"));
    expect(content.indexOf("Takes part in campaign")).toBeLessThan(content.indexOf("Two people are needed"));
    fireEvent.press(screen.getByTestId("listing-campaign-badge"));
    fireEvent.press(screen.getByText("Campaign page: campaign-1"));
    expect(await screen.findByText("Community garden")).toBeTruthy();
  });

  it("keeps the back button outside the scrolling content", () => {
    const onBack = jest.fn();
    const screen = render(
      <SafeAreaProvider>
        <PaperProvider>
          <NeedDetailScreen needId={need.id} need={need} onBack={onBack} />
        </PaperProvider>
      </SafeAreaProvider>
    );

    const scroll = screen.getByTestId("need-detail-scroll");
    expect(within(scroll).queryByLabelText("Back")).toBeNull();
    expect(within(scroll).getByText(need.title)).toBeTruthy();
    fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y: 200 } } });
    fireEvent.press(screen.getByLabelText("Back"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("uses edge back and disables it for the claim dialog and image viewer", async () => {
    const onBack = jest.fn();
    const screen = render(
      <SafeAreaProvider>
        <PaperProvider>
          <NeedDetailScreen needId={need.id} need={{ ...need, imageUrls: ["https://example.com/image.jpg"] }} currentAccountId="account-2" onBack={onBack} />
        </PaperProvider>
      </SafeAreaProvider>
    );
    const swipe = () => act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
      { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
    ]));

    fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
    swipe();
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText("Cancel"));
    fireEvent.press(screen.getByTestId("need-detail-scroll").findByType(Image).parent!);
    swipe();
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.press(screen.getByLabelText("Close"));
    await waitFor(() => expect(getByGestureTestId("edge-swipe-back").config.enabled).toBe(true));
    swipe();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("supports edge back in need loading and error states", () => {
    const onBack = jest.fn();
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} loading onBack={onBack} /></PaperProvider></SafeAreaProvider>);
    const swipe = () => act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
      { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
    ]));
    swipe();
    screen.rerender(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} errorMessage="offline" onBack={onBack} /></PaperProvider></SafeAreaProvider>);
    swipe();
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("shows public need information and opens the creator profile", () => {
    const onOpenCreatorAccount = jest.fn();
    const screen = render(
      <SafeAreaProvider>
        <PaperProvider>
          <NeedDetailScreen
            needId={need.id}
            need={need}
            onOpenCreatorAccount={onOpenCreatorAccount}
          />
        </PaperProvider>
      </SafeAreaProvider>
    );

    expect(screen.getByText("Help moving a cabinet")).toBeTruthy();
    expect(screen.getByText("Two people are needed on Saturday.")).toBeTruthy();
    expect(screen.getByText("Multiple people required")).toBeTruthy();
    expect(screen.getByText("Central district")).toBeTruthy();
    expect(screen.getByText("Requested by")).toBeTruthy();

    fireEvent.press(screen.getByText("Alex Morgan"));
    expect(onOpenCreatorAccount).toHaveBeenCalledWith("account-1");
  });

  it("shows chat and claim actions to a signed-in non-owner", async () => {
    const onOpenNeedChat = jest.fn();
    mockClaimNeedById.mockResolvedValue({ id: "claim-1", needId: need.id, status: "OPEN" });
    const screen = render(
      <SafeAreaProvider>
        <PaperProvider>
          <NeedDetailScreen
            needId={need.id}
            need={need}
            currentAccountId="account-2"
            onOpenNeedChat={onOpenNeedChat}
          />
        </PaperProvider>
      </SafeAreaProvider>
    );

    fireEvent.press(screen.getByLabelText("Chat"));
    expect(onOpenNeedChat).toHaveBeenCalledWith(need);

    fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
    expect(screen.getByTestId("need-claim-dialog")).toBeTruthy();
    fireEvent.changeText(screen.getByPlaceholderText("Explain how you can help"), "  I can help Saturday.  ");
    fireEvent.press(screen.getByText("Submit claim"));

    await waitFor(() => expect(mockClaimNeedById).toHaveBeenCalledWith(need.id, "I can help Saturday."));
    await waitFor(() => expect(screen.getByRole("button", { name: "Update claim note" })).toBeTruthy());
  });

  it("hides chat and claim actions from the need creator", () => {
    const screen = render(
      <SafeAreaProvider>
        <PaperProvider>
          <NeedDetailScreen
            needId={need.id}
            need={need}
            currentAccountId={need.creatorAccountId}
            onOpenNeedChat={jest.fn()}
          />
        </PaperProvider>
      </SafeAreaProvider>
    );

    expect(screen.queryByLabelText("Chat")).toBeNull();
    expect(screen.queryByRole("button", { name: "Propose help" })).toBeNull();
  });

  it.each(["Chat", "Propose help"])("gates guest %s with login and registration without issuing requests", (action) => {
    const requestAuth = jest.fn();
    const onOpenNeedChat = jest.fn();
    const screen = render(
      <ListingAuthContext.Provider value={requestAuth}>
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} onOpenNeedChat={onOpenNeedChat} /></PaperProvider></SafeAreaProvider>
      </ListingAuthContext.Provider>
    );
    fireEvent.press(screen.getByRole("button", { name: action }));
    expect(screen.getByTestId("listing-auth-prompt")).toBeTruthy();
    expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create account" })).toBeTruthy();
    expect(getByGestureTestId("edge-swipe-back").config.enabled).toBe(false);
    fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("listing-auth-prompt")).toBeNull();
    expect(requestAuth).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole("button", { name: action }));
    fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
    expect(requestAuth).toHaveBeenLastCalledWith("login", { kind: "need", id: need.id });
    expect(screen.queryByTestId("listing-auth-prompt")).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: action }));
    fireEvent.press(screen.getByRole("button", { name: "Create account" }));
    expect(requestAuth).toHaveBeenLastCalledWith("register", { kind: "need", id: need.id });
    expect(mockClaimNeedById).not.toHaveBeenCalled();
    expect(onOpenNeedChat).not.toHaveBeenCalled();
  });

  it("shows the localized French help button", () => {
    const i18n = createInstance();
    void i18n.init({ lng: "fr", initAsync: false, defaultNS: "common", resources: { fr: { common: frCommon, us2: frUs2 } } });
    const screen = render(
      <I18nextProvider i18n={i18n}>
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} currentAccountId="account-2" /></PaperProvider></SafeAreaProvider>
      </I18nextProvider>
    );
    fireEvent.press(screen.getByRole("button", { name: "Proposer son aide" }));
    expect(screen.getByTestId("need-claim-dialog")).toBeTruthy();
  });

  it("prefills and updates an existing open claim", () => {
    const needWithClaim: NeedDetailItem = {
      ...need,
      ownClaim: {
        id: "claim-1",
        message: "I am available Sunday.",
        status: NeedClaimStatus.Open
      }
    };
    const screen = render(
      <SafeAreaProvider>
        <PaperProvider>
          <NeedDetailScreen
            needId={need.id}
            need={needWithClaim}
            currentAccountId="account-2"
          />
        </PaperProvider>
      </SafeAreaProvider>
    );

    fireEvent.press(screen.getByRole("button", { name: "Update claim note" }));

    expect(screen.getByText("Update your claim")).toBeTruthy();
    expect(screen.getByDisplayValue("I am available Sunday.")).toBeTruthy();
    expect(screen.getByText("Save claim")).toBeTruthy();
  });
});