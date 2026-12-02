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
import { NeedClaimStatus, NeedIntensity } from "../../src/services/graphql/generated";
import type { NeedDetailItem } from "../../src/services/graphql/needs";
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

  it("hides the help action from signed-out visitors", () => {
    const screen = render(
      <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} /></PaperProvider></SafeAreaProvider>
    );
    expect(screen.queryByRole("button", { name: "Propose help" })).toBeNull();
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