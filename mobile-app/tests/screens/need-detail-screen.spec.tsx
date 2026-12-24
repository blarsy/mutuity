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
import { apolloClient } from "../../src/services/graphql/client";
import { ApolloLink, Observable } from "@apollo/client";
import { print } from "graphql";
import frCommon from "../../src/i18n/locales/fr/common.json";
import frUs2 from "../../src/i18n/locales/fr/us2.json";

import "../../src/i18n";

const mockClaimNeedById = jest.fn();
const mockFetchNeedById = jest.fn();
const mockFetchPublicListingState = jest.fn();

jest.mock("../../src/services/graphql/needs", () => ({
  ...jest.requireActual("../../src/services/graphql/needs"),
  claimNeedById: (...args: unknown[]) => mockClaimNeedById(...args),
  fetchNeedById: (...args: unknown[]) => mockFetchNeedById(...args)
}));

jest.mock("../../src/services/graphql/publicDeletionState", () => ({
  ...jest.requireActual("../../src/services/graphql/publicDeletionState"),
  fetchPublicListingState: (...args: unknown[]) => mockFetchPublicListingState(...args)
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("NeedDetailScreen", () => {
  beforeEach(() => {
    mockClaimNeedById.mockReset();
    mockFetchNeedById.mockReset().mockResolvedValue(null);
    mockFetchPublicListingState.mockReset().mockResolvedValue(null);
    (fetchListingCampaign as jest.Mock).mockReset().mockResolvedValue(null);
  });

  it("loads and normalizes isActive from the actual need detail query", async () => {
    const query = jest.spyOn(apolloClient, "query").mockResolvedValue({ data: { publicListingState: "DELETED", needById: {
      id: need.id, title: need.title, creatorAccountId: need.creatorAccountId, isActive: false,
      accountByCreatorAccountId: { displayName: need.creatorDisplayName },
      needClaimsByNeedId: { nodes: [] }
    } } } as never);
    try {
      const actual = jest.requireActual<typeof import("../../src/services/graphql/needs")>("../../src/services/graphql/needs");
      const result = await actual.fetchNeedById(need.id, need.creatorAccountId);
      expect(result?.isActive).toBe(false);
      expect(query).toHaveBeenCalledWith(expect.objectContaining({ variables: { id: need.id }, fetchPolicy: "no-cache", context: { queryDeduplication: false } }));
      const document = query.mock.calls[0]![0].query;
      expect(print(document)).toMatch(/\bisActive\b/);
      expect(print(document)).toContain('publicListingState(pKind: "need", pId: $id)');
    } finally {
      query.mockRestore();
    }
  });

  it("shows a localized deleted label only after a missing need is confirmed deleted", async () => {
    mockFetchPublicListingState.mockResolvedValue("DELETED");
    const i18n = createInstance();
    void i18n.init({ lng: "fr", initAsync: false, defaultNS: "common", resources: { fr: { common: frCommon, us2: frUs2 } } });
    const screen = render(<I18nextProvider i18n={i18n}><SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} /></PaperProvider></SafeAreaProvider></I18nextProvider>);
    expect(await screen.findByText("Cette annonce a été supprimée.")).toBeTruthy();
    expect(mockFetchNeedById).toHaveBeenCalledWith(need.id, null);
    expect(mockFetchPublicListingState).toHaveBeenCalledWith("need", need.id);
  });

  it.each([null, "ACTIVE", "UNAVAILABLE", "UNKNOWN"])("keeps the unavailable message for public state %s", async (state) => {
    mockFetchPublicListingState.mockResolvedValue(state);
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} /></PaperProvider></SafeAreaProvider>);
    expect(await screen.findByText("This need is not available anymore.")).toBeTruthy();
    expect(screen.queryByText("This listing has been deleted.")).toBeNull();
  });

  it.each(["detail", "public state"])("retries a failed %s request", async (stage) => {
    if (stage === "detail") mockFetchNeedById.mockRejectedValueOnce(new Error("offline"));
    else mockFetchPublicListingState.mockRejectedValueOnce(new Error("offline"));
    mockFetchPublicListingState.mockResolvedValue("DELETED");
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} /></PaperProvider></SafeAreaProvider>);
    expect(await screen.findByText("We could not load this need.")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Retry"));
    expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
    expect(mockFetchNeedById).toHaveBeenCalledTimes(2);
  });

  it("retains the owner's inactive detail and disables help for non-owners", async () => {
    mockFetchNeedById.mockResolvedValue({ ...need, isActive: false });
    const view = (viewer: string) => <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} currentAccountId={viewer} campaignBadge={null} /></PaperProvider></SafeAreaProvider>;
    const screen = render(view(need.creatorAccountId));
    expect(await screen.findByText(need.title)).toBeTruthy();
    expect(screen.getByText("This need is no longer active.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Propose help" })).toBeNull();
    expect(mockFetchPublicListingState).not.toHaveBeenCalled();
    screen.rerender(view("account-2"));
    expect(await screen.findByText(need.title)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Propose help" })).toBeDisabled();
    expect(screen.getByText("This need is no longer active.")).toBeTruthy();
  });

  it("renders a deleted owner's actual Apollo row but never an admin's row, including a late owner response", async () => {
    const originalLink = apolloClient.link;
    const responses: Array<(result: ApolloLink.Result) => void> = [];
    apolloClient.setLink(new ApolloLink(() => new Observable(observer => {
      responses.push(result => { observer.next(result); observer.complete(); });
    })));
    const actual = jest.requireActual<typeof import("../../src/services/graphql/needs")>("../../src/services/graphql/needs");
    mockFetchNeedById.mockImplementation(actual.fetchNeedById);
    mockFetchPublicListingState.mockResolvedValue("DELETED");
    const raw = { id: need.id, title: need.title, creatorAccountId: need.creatorAccountId, isActive: false,
      accountByCreatorAccountId: { displayName: need.creatorDisplayName, avatarUrl: null }, needClaimsByNeedId: { nodes: [] } };
    const view = (viewer: string) => <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} currentAccountId={viewer} campaignBadge={null} /></PaperProvider></SafeAreaProvider>;
    const screen = render(view("account-1"));
    try {
      await waitFor(() => expect(responses).toHaveLength(1));
      await act(async () => { responses[0]!({ data: { publicListingState: "DELETED", needById: raw } }); });
      expect(await screen.findByText(need.title)).toBeTruthy();
      expect(screen.getByText("This need is no longer active.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Propose help" })).toBeNull();
      screen.rerender(view("account-2"));
      await waitFor(() => expect(responses).toHaveLength(2));
      await act(async () => { responses[1]!({ data: { publicListingState: "DELETED", needById: raw } }); });
      expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
      expect(screen.queryByText(need.title)).toBeNull();

      screen.rerender(view("account-1"));
      await waitFor(() => expect(responses).toHaveLength(3));
      mockFetchPublicListingState.mockResolvedValue("UNAVAILABLE");
      screen.rerender(view("admin"));
      await waitFor(() => expect(responses).toHaveLength(4));
      await act(async () => { responses[3]!({ data: { publicListingState: "UNAVAILABLE", needById: raw } }); });
      expect(await screen.findByText("This need is not available anymore.")).toBeTruthy();
      await act(async () => { responses[2]!({ data: { publicListingState: "DELETED", needById: raw } }); });
      expect(screen.queryByText(need.title)).toBeNull();
    } finally {
      screen.unmount();
      apolloClient.setLink(originalLink);
    }
  });

  it("blocks an open claim dialog if the need becomes inactive", () => {
    const view = (isActive: boolean) => <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, isActive }} currentAccountId="account-2" campaignBadge={null} /></PaperProvider></SafeAreaProvider>;
    const screen = render(view(true));
    fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
    screen.rerender(view(false));
    fireEvent.press(screen.getByText("Submit claim"));
    expect(mockClaimNeedById).not.toHaveBeenCalled();
    expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
  });

  it("ignores late detail results after changing need or viewer", async () => {
    const first = deferred<NeedDetailItem | null>();
    const second = deferred<NeedDetailItem | null>();
    const third = deferred<NeedDetailItem | null>();
    mockFetchNeedById.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
    const view = (id: string, viewer: string) => <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={id} currentAccountId={viewer} campaignBadge={null} /></PaperProvider></SafeAreaProvider>;
    const screen = render(view(need.id, "account-1"));
    screen.rerender(view("need-2", "account-1"));
    screen.rerender(view("need-2", "account-2"));
    await act(async () => { third.resolve({ ...need, id: "need-2", title: "Current need" }); await third.promise; });
    expect(screen.getByText("Current need")).toBeTruthy();
    await act(async () => { first.resolve(need); second.resolve({ ...need, id: "need-2", title: "Other viewer data" }); await Promise.all([first.promise, second.promise]); });
    expect(screen.getByText("Current need")).toBeTruthy();
    expect(screen.queryByText(need.title)).toBeNull();
    expect(screen.queryByText("Other viewer data")).toBeNull();
    expect(mockFetchPublicListingState).not.toHaveBeenCalled();
  });

  it("ignores a late deleted-state response after a viewer change and unmount", async () => {
    const state = deferred<string | null>();
    mockFetchPublicListingState.mockReturnValueOnce(state.promise);
    mockFetchNeedById.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...need, title: "Visible to new viewer" });
    const view = (viewer: string) => <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} currentAccountId={viewer} campaignBadge={null} /></PaperProvider></SafeAreaProvider>;
    const screen = render(view("account-1"));
    await waitFor(() => expect(mockFetchPublicListingState).toHaveBeenCalledTimes(1));
    screen.rerender(view("account-2"));
    expect(await screen.findByText("Visible to new viewer")).toBeTruthy();
    await act(async () => { state.resolve("DELETED"); await state.promise; });
    expect(screen.getByText("Visible to new viewer")).toBeTruthy();
    expect(screen.queryByText("This listing has been deleted.")).toBeNull();
    screen.unmount();
  });

  it("does not start a state lookup when an in-flight detail request resolves after unmount", async () => {
    const pending = deferred<NeedDetailItem | null>();
    mockFetchNeedById.mockReturnValue(pending.promise);
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} /></PaperProvider></SafeAreaProvider>);
    screen.unmount();
    await act(async () => { pending.resolve(null); await pending.promise; });
    expect(mockFetchPublicListingState).not.toHaveBeenCalled();
  });

  it("ignores a public-state failure after unmount", async () => {
    const pending = deferred<string | null>();
    mockFetchPublicListingState.mockReturnValue(pending.promise);
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} /></PaperProvider></SafeAreaProvider>);
    await waitFor(() => expect(mockFetchPublicListingState).toHaveBeenCalledTimes(1));
    screen.unmount();
    await act(async () => { pending.reject(new Error("offline")); await pending.promise.catch(() => undefined); });
  });

  it("does not leak a submitted claim or open dialog across viewers", async () => {
    mockClaimNeedById.mockResolvedValue({ id: "claim-1", needId: need.id, status: NeedClaimStatus.Open });
    const view = (viewer: string) => <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} currentAccountId={viewer} campaignBadge={null} /></PaperProvider></SafeAreaProvider>;
    const screen = render(view("account-2"));
    fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
    fireEvent.press(screen.getByText("Submit claim"));
    expect(await screen.findByRole("button", { name: "Update claim note" })).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Update claim note" }));
    screen.rerender(view("account-3"));
    expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Propose help" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Update claim note" })).toBeNull();
  });

  it("places the public campaign badge before the description and expiration and opens it", async () => {
    (fetchListingCampaign as jest.Mock).mockResolvedValue({ id: "campaign-1", title: "Community garden", startAt: "2000-01-01T00:00:00Z", endAt: "2100-01-01T00:00:00Z" });
    const screen = render(<SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={need} /></PaperProvider></SafeAreaProvider>);
    await screen.findByText("Community garden");
    expect(fetchListingCampaign).toHaveBeenCalledWith("need", need.id);
    const content = JSON.stringify(screen.toJSON());
    expect(content.indexOf("Takes part in campaign")).toBeLessThan(content.indexOf("Two people are needed"));
    expect(content.indexOf("Two people are needed")).toBeLessThan(content.indexOf("Expiration"));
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

  describe("expired needs", () => {
    const now = Date.parse("2026-12-23T12:00:00.000Z");
    const future = now + 60_000;
    let clockTime: number;
    let clock: jest.SpyInstance;

    beforeEach(() => {
      const realNow = Date.now.bind(Date);
      const start = realNow();
      clockTime = now;
      clock = jest.spyOn(Date, "now").mockImplementation(() => clockTime + realNow() - start);
    });

    afterEach(() => {
      clock.mockRestore();
    });

    it.each([
      { viewer: "signed-in", accountId: "account-2", ownClaim: null, action: "Propose help" },
      { viewer: "guest", accountId: null, ownClaim: null, action: "Propose help" },
      { viewer: "signed-in with an open claim", accountId: "account-2", ownClaim: { id: "claim-1", message: "Available", status: NeedClaimStatus.Open }, action: "Update claim note" }
    ])("shows the notice and prevents claims for an expired need: $viewer", ({ accountId, ownClaim, action }) => {
      const requestAuth = jest.fn();
      const onOpenNeedChat = jest.fn();
      const expiredNeed = { ...need, expiresAt: new Date(now - 1).toISOString(), ownClaim };
      const screen = render(
        <ListingAuthContext.Provider value={requestAuth}>
          <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={expiredNeed} currentAccountId={accountId} onOpenNeedChat={onOpenNeedChat} campaignBadge={null} /></PaperProvider></SafeAreaProvider>
        </ListingAuthContext.Provider>
      );

      expect(screen.getByText("This need is no longer active.")).toBeTruthy();
      expect(screen.getByText(need.title)).toBeTruthy();
      expect(screen.getByText(need.description!)).toBeTruthy();
      const button = screen.getByRole("button", { name: action });
      expect(button).toBeDisabled();
      fireEvent.press(button);
      expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
      expect(screen.queryByTestId("listing-auth-prompt")).toBeNull();
      expect(mockClaimNeedById).not.toHaveBeenCalled();
      expect(requestAuth).not.toHaveBeenCalled();

      fireEvent.press(screen.getByLabelText("Chat"));
      if (accountId) {
        expect(onOpenNeedChat).toHaveBeenCalledWith(expiredNeed);
      } else {
        expect(screen.getByTestId("listing-auth-prompt")).toBeTruthy();
        expect(onOpenNeedChat).not.toHaveBeenCalled();
      }
    });

    it("shows the notice to the owner without exposing a claim action", () => {
      clock.mockReturnValue(now);
      const screen = render(
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt: new Date(now).toISOString() }} currentAccountId={need.creatorAccountId} campaignBadge={null} /></PaperProvider></SafeAreaProvider>
      );
      expect(screen.getByText("This need is no longer active.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Propose help" })).toBeNull();
    });

    it("shows the French expiration notice", () => {
      const i18n = createInstance();
      void i18n.init({ lng: "fr", initAsync: false, defaultNS: "common", resources: { fr: { common: frCommon, us2: frUs2 } } });
      const screen = render(
        <I18nextProvider i18n={i18n}>
          <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt: new Date(now - 1).toISOString() }} currentAccountId="account-2" campaignBadge={null} /></PaperProvider></SafeAreaProvider>
        </I18nextProvider>
      );
      expect(screen.getByText("Ce besoin n'est plus actif.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Proposer son aide" })).toBeDisabled();
    });

    it.each([
      { label: "a future expiration", expiresAt: new Date(future).toISOString() },
      { label: "no expiration", expiresAt: null },
      { label: "an invalid expiration", expiresAt: "invalid" }
    ])("keeps claims enabled with $label", ({ expiresAt }) => {
      const screen = render(
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt }} currentAccountId="account-2" campaignBadge={null} /></PaperProvider></SafeAreaProvider>
      );
      expect(screen.queryByText("This need is no longer active.")).toBeNull();
      const button = screen.getByRole("button", { name: "Propose help" });
      expect(button).toBeEnabled();
      fireEvent.press(button);
      expect(screen.getByTestId("need-claim-dialog")).toBeTruthy();
    });

    it("allows a signed-in user to submit a claim before expiration", async () => {
      mockClaimNeedById.mockResolvedValue({ id: "claim-1", needId: need.id, status: NeedClaimStatus.Open });
      const screen = render(
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt: new Date(future).toISOString() }} currentAccountId="account-2" campaignBadge={null} /></PaperProvider></SafeAreaProvider>
      );
      fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
      fireEvent.changeText(screen.getByPlaceholderText("Explain how you can help"), "  I can help.  ");
      fireEvent.press(screen.getByText("Submit claim"));
      await waitFor(() => expect(mockClaimNeedById).toHaveBeenCalledWith(need.id, "I can help."));
      await waitFor(() => expect(screen.getByRole("button", { name: "Update claim note" })).toBeEnabled());
      expect(screen.queryByText("This need is no longer active.")).toBeNull();
    });

    it("still prompts a guest to sign in before expiration", () => {
      const screen = render(
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt: new Date(future).toISOString() }} campaignBadge={null} /></PaperProvider></SafeAreaProvider>
      );
      fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
      expect(screen.getByTestId("listing-auth-prompt")).toBeTruthy();
      expect(mockClaimNeedById).not.toHaveBeenCalled();
    });

    it.each(["signed-in", "guest"])("rechecks the deadline when a %s presses a stale enabled action", (viewer) => {
      const requestAuth = jest.fn();
      const screen = render(
        <ListingAuthContext.Provider value={requestAuth}>
          <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt: new Date(future).toISOString() }} currentAccountId={viewer === "guest" ? null : "account-2"} campaignBadge={null} /></PaperProvider></SafeAreaProvider>
        </ListingAuthContext.Provider>
      );
      const button = screen.getByRole("button", { name: "Propose help" });
      expect(button).toBeEnabled();
      clockTime = future;
      fireEvent.press(button);
      expect(screen.getByText("This need is no longer active.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Propose help" })).toBeDisabled();
      expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
      expect(screen.queryByTestId("listing-auth-prompt")).toBeNull();
      expect(requestAuth).not.toHaveBeenCalled();
      expect(mockClaimNeedById).not.toHaveBeenCalled();
    });

    it.each([
      { label: "new claim", ownClaim: null, action: "Propose help", submit: "Submit claim" },
      { label: "claim update", ownClaim: { id: "claim-1", message: "Available", status: NeedClaimStatus.Open }, action: "Update claim note", submit: "Save claim" }
    ])("blocks $label submission when the need expires while the dialog is open", ({ ownClaim, action, submit }) => {
      const screen = render(
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, ownClaim, expiresAt: new Date(future).toISOString() }} currentAccountId="account-2" campaignBadge={null} /></PaperProvider></SafeAreaProvider>
      );
      fireEvent.press(screen.getByRole("button", { name: action }));
      expect(screen.getByTestId("need-claim-dialog")).toBeTruthy();
      clockTime = future;
      fireEvent.press(screen.getByText(submit));
      expect(mockClaimNeedById).not.toHaveBeenCalled();
      expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
      expect(screen.getByText("This need is no longer active.")).toBeTruthy();
      expect(screen.getByRole("button", { name: action })).toBeDisabled();
    });

    it("blocks submission if refreshed need data expires while the dialog is open", () => {
      const renderNeed = (expiresAt: string) => (
        <SafeAreaProvider><PaperProvider><NeedDetailScreen needId={need.id} need={{ ...need, expiresAt }} currentAccountId="account-2" campaignBadge={null} /></PaperProvider></SafeAreaProvider>
      );
      const screen = render(renderNeed(new Date(future).toISOString()));
      fireEvent.press(screen.getByRole("button", { name: "Propose help" }));
      screen.rerender(renderNeed(new Date(now - 1).toISOString()));
      expect(screen.getByText("This need is no longer active.")).toBeTruthy();
      fireEvent.press(screen.getByText("Submit claim"));
      expect(mockClaimNeedById).not.toHaveBeenCalled();
      expect(screen.queryByTestId("need-claim-dialog")).toBeNull();
    });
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