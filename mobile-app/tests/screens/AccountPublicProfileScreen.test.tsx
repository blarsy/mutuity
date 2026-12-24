import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { Image, Linking, Pressable, Text, View } from "react-native";
import { PaperProvider } from "react-native-paper";

import { AccountPublicProfileScreen } from "../../src/screens/profile/AccountPublicProfileScreen";
import type { MyProfileRecord } from "../../src/screens/profile/MyProfileScreen";
import { NeedIntensity } from "../../src/services/graphql/generated";
import { useCurrentAccount } from "../../src/services/auth/useCurrentAccount";
import { AccountPublicProfileNavigator } from "../../src/navigation/AccountPublicProfileNavigator";
import { fetchPublicProfileWithState } from "../../src/services/graphql/profile";
import { fetchPublicAccountState } from "../../src/services/graphql/publicDeletionState";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

jest.mock("../../src/screens/resources/ResourceDetailScreen", () => ({
  ResourceDetailScreen: jest.fn()
}));

jest.mock("../../src/screens/needs/NeedDetailScreen", () => ({
  NeedDetailScreen: jest.fn()
}));

import { ResourceDetailScreen } from "../../src/screens/resources/ResourceDetailScreen";
import { NeedDetailScreen } from "../../src/screens/needs/NeedDetailScreen";

jest.mock("../../src/services/auth/useCurrentAccount", () => ({
  useCurrentAccount: jest.fn()
}));

jest.mock("../../src/services/graphql/contribution", () => ({
  giftTokens: jest.fn(),
  getGiftErrorMessage: jest.fn()
}));

jest.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (_key: string, options?: { defaultValue?: string; amount?: number }) =>
      (options?.defaultValue ?? _key).replace("{{amount}}", String(options?.amount ?? "")),
    i18n: { language: "en" }
  })
}));

jest.mock("../../src/services/graphql/profile", () => ({
  fetchPublicProfileWithState: jest.fn()
}));

jest.mock("../../src/services/graphql/publicDeletionState", () => ({
  fetchPublicAccountState: jest.fn(),
  requirePublicAccountState: jest.requireActual("../../src/services/graphql/publicDeletionState").requirePublicAccountState
}));

const profile: MyProfileRecord = {
  accountId: "00000000-0000-0000-0000-000000000111",
  displayName: "Nora Ibrahim",
  email: "",
  avatarUrl: null,
  location: {
    label: "Lyon, France",
    latitude: 45.764,
    longitude: 4.8357
  },
  bio: "Community gardener and repair volunteer.",
  profileLinks: [
    {
      type: "website",
      label: "Website",
      url: "https://example.com"
    }
  ],
  resources: [
    {
      id: "11111111-1111-1111-1111-111111111111",
      title: "Bike repair support",
      description: "I can help tune and fix bikes.",
      imageUrls: [],
      createdAt: "2026-06-01T10:00:00.000Z",
      canBeExchanged: true,
      canBeGifted: false
    }
  ],
  needs: [
    {
      id: "22222222-2222-2222-2222-222222222222",
      title: "Help planting seedlings",
      description: "Looking for an extra pair of hands in the community garden.",
      imageUrls: ["https://example.com/seedlings.jpg"],
      createdAt: "2026-06-02T10:00:00.000Z",
      proposedTokenAmount: 12,
      intensity: NeedIntensity.Sharing
    }
  ]
};

describe("AccountPublicProfileScreen", () => {
  beforeEach(() => {
    (fetchPublicProfileWithState as jest.Mock).mockReset();
    (fetchPublicAccountState as jest.Mock).mockReset();
    jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    (useCurrentAccount as jest.Mock).mockReturnValue({ authenticated: true, accountId: "sender-account" });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("checks deletion first and never fetches a deleted account's profile or listings", async () => {
    (fetchPublicAccountState as jest.Mock).mockResolvedValue("DELETED");
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(await screen.findByText("This account has been deleted.")).toBeTruthy();
    expect(fetchPublicAccountState).toHaveBeenCalledWith(profile.accountId);
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
    expect(screen.queryByText(profile.displayName)).toBeNull();
    expect(screen.queryByText("Bike repair support")).toBeNull();
    expect(screen.queryByRole("button", { name: "giftForm.title" })).toBeNull();
  });

  it("loads a profile only after active state checks", async () => {
    let resolveState!: (value: string | null) => void;
    (fetchPublicAccountState as jest.Mock).mockReturnValue(new Promise((resolve) => { resolveState = resolve; }));
    (fetchPublicProfileWithState as jest.Mock).mockResolvedValue({ state: "ACTIVE", profile });
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
    (fetchPublicAccountState as jest.Mock).mockResolvedValue("ACTIVE");
    await act(async () => { resolveState("ACTIVE"); });
    expect(await screen.findByText(profile.displayName)).toBeTruthy();
    expect(fetchPublicProfileWithState).toHaveBeenCalledWith(profile.accountId);
  });

  it("preserves unavailable for a missing or unverified account with the actual null state", async () => {
    (fetchPublicAccountState as jest.Mock).mockResolvedValue(null);
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(await screen.findByText("This profile is not available.")).toBeTruthy();
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
  });

  it("does not load profile data when the state lookup fails and can retry", async () => {
    (fetchPublicAccountState as jest.Mock).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("DELETED");
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(await screen.findByText("We could not load this profile.")).toBeTruthy();
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText("Retry"));
    expect(await screen.findByText("This account has been deleted.")).toBeTruthy();
  });

  it("ignores a previous account lookup after the account changes", async () => {
    let resolveFirst!: (value: string | null) => void;
    (fetchPublicAccountState as jest.Mock).mockImplementation((id: string) => id === "first"
      ? new Promise((resolve) => { resolveFirst = resolve; }) : Promise.resolve("DELETED"));
    const screen = render(<AccountPublicProfileScreen accountId="first" />);
    screen.rerender(<AccountPublicProfileScreen accountId="second" />);
    expect(await screen.findByText("This account has been deleted.")).toBeTruthy();
    await act(async () => { resolveFirst(null); });
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
  });

  it("hides a previously loaded profile while checking the next account", async () => {
    let resolveSecond!: (value: string | null) => void;
    (fetchPublicAccountState as jest.Mock).mockImplementation((id: string) => id === profile.accountId
      ? Promise.resolve("ACTIVE") : new Promise((resolve) => { resolveSecond = resolve; }));
    (fetchPublicProfileWithState as jest.Mock).mockResolvedValue({ state: "ACTIVE", profile });
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(await screen.findByText(profile.displayName)).toBeTruthy();
    screen.rerender(<AccountPublicProfileScreen accountId="second" />);
    expect(screen.queryByText(profile.displayName)).toBeNull();
    expect(screen.queryByText("Bike repair support")).toBeNull();
    await act(async () => { resolveSecond("DELETED"); });
    expect(await screen.findByText("This account has been deleted.")).toBeTruthy();
    expect(fetchPublicProfileWithState).toHaveBeenCalledTimes(1);
  });

  it("keeps injected story profiles network-free", () => {
    render(<AccountPublicProfileScreen accountId={profile.accountId} profile={profile} />);
    expect(fetchPublicAccountState).not.toHaveBeenCalled();
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
  });

  it.each(["DELETED", null])("discards stale profile when the final state becomes %s", async (state) => {
    (fetchPublicAccountState as jest.Mock).mockResolvedValueOnce("ACTIVE").mockResolvedValueOnce(state);
    (fetchPublicProfileWithState as jest.Mock).mockResolvedValue({ state: "ACTIVE", profile });
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(await screen.findByText(state === "DELETED" ? "This account has been deleted." : "This profile is not available.")).toBeTruthy();
    expect(screen.queryByText(profile.displayName)).toBeNull();
  });

  it("does not show a stale profile when the final state errors", async () => {
    (fetchPublicAccountState as jest.Mock).mockResolvedValueOnce("ACTIVE").mockRejectedValueOnce(new Error("offline"));
    (fetchPublicProfileWithState as jest.Mock).mockResolvedValue({ state: "ACTIVE", profile });
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} />);
    expect(await screen.findByText("We could not load this profile.")).toBeTruthy();
    expect(screen.queryByText(profile.displayName)).toBeNull();
  });

  it("shows the richer public profile information when it is available", () => {
    const screen = render(
      <AccountPublicProfileScreen
        accountId={profile.accountId}
        profile={profile}
      />
    );

    fireEvent.press(screen.getByRole("button", { name: "More info" }));

    expect(screen.getByText("Community gardener and repair volunteer.")).toBeTruthy();
    expect(screen.getByText("Website")).toBeTruthy();
    expect(screen.getByText("Available resources")).toBeTruthy();
    expect(screen.getByText("Bike repair support")).toBeTruthy();
    expect(screen.getByText("Available needs")).toBeTruthy();
    expect(screen.getByText("Help planting seedlings")).toBeTruthy();
  });

  it("hides more info when bio, links and location are absent, even if listings exist", () => {
    const emptyProfile = { ...profile, bio: "  ", profileLinks: [], location: null };
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} profile={emptyProfile} />);

    expect(screen.queryByRole("button", { name: "More info" })).toBeNull();
    expect(screen.queryByText("Bio")).toBeNull();
    expect(screen.queryByText("Links")).toBeNull();
    expect(screen.queryByText("Location")).toBeNull();
    expect(screen.getByText("Bike repair support")).toBeTruthy();
    expect(screen.getByText("Help planting seedlings")).toBeTruthy();
  });

  it.each([
    { field: "bio", bio: "Just a bio", profileLinks: [], location: null, expected: "Just a bio" },
    { field: "links", bio: "", profileLinks: profile.profileLinks ?? [], location: null, expected: "Website" },
    { field: "location", bio: "", profileLinks: [], location: profile.location, expected: "Location" }
  ])("offers more info when only $field is present", ({ bio, profileLinks, location, expected }) => {
    const screen = render(
      <AccountPublicProfileScreen accountId={profile.accountId} profile={{ ...profile, bio, profileLinks, location }} />
    );

    fireEvent.press(screen.getByRole("button", { name: "More info" }));
    expect(screen.getByText(expected)).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Less info" }));
    expect(screen.queryByText(expected)).toBeNull();
  });

  it("removes an open more-info section if its content disappears", () => {
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} profile={profile} />);
    fireEvent.press(screen.getByRole("button", { name: "More info" }));

    screen.rerender(
      <AccountPublicProfileScreen
        accountId={profile.accountId}
        profile={{ ...profile, bio: "", profileLinks: [], location: { label: "  " } }}
      />
    );

    expect(screen.queryByRole("button", { name: "Less info" })).toBeNull();
    expect(screen.queryByText("Bio")).toBeNull();
    expect(screen.queryByText("Links")).toBeNull();
    expect(screen.queryByText("Location")).toBeNull();
  });

  it("matches resource card layout and typography while retaining need metadata", () => {
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} profile={profile} />);
    const resourceCard = screen.getByTestId(`resource-card-${profile.resources![0]!.id}`);
    const needCard = screen.getByTestId(`need-card-${profile.needs![0]!.id}`);
    const needContent = within(needCard);

    expect(needCard.props.style).toEqual(resourceCard.props.style);
    expect(needContent.getByText("Help planting seedlings").props.style).toEqual(
      within(resourceCard).getByText("Bike repair support").props.style
    );
    expect(needContent.getByText("Help planting seedlings").props.numberOfLines).toBe(2);
    expect(needContent.getByText("Published 06/02/2026")).toBeTruthy();
    expect(needContent.getByText("Requested by Nora Ibrahim")).toBeTruthy();
    expect(within(resourceCard).getByText("Brought by Nora Ibrahim")).toBeTruthy();
    expect(needContent.getByText("Level 2")).toBeTruthy();
    expect(needContent.getByText("12 Topes")).toBeTruthy();
    expect(needCard.findByType(Image).props.source).toEqual({ uri: "https://example.com/seedlings.jpg" });
    expect(needCard.findByType(Image).props.style).toMatchObject({ width: 92, height: 92 });
  });

  it("uses the resource-style image fallback and handles missing publication dates", () => {
    const need = { ...profile.needs![0]!, imageUrls: [], createdAt: null };
    const screen = render(
      <AccountPublicProfileScreen accountId={profile.accountId} profile={{ ...profile, needs: [need] }} />
    );

    expect(screen.getByTestId(`need-card-image-fallback-${need.id}`).props.style).toMatchObject({ width: 92, height: 92 });
    expect(within(screen.getByTestId(`need-card-${need.id}`)).getByText("Published -")).toBeTruthy();
  });

  it("opens the selected resource or need when its card is pressed", () => {
    const onOpenResource = jest.fn();
    const onOpenNeed = jest.fn();
    const screen = render(
      <AccountPublicProfileScreen
        accountId={profile.accountId}
        profile={profile}
        onOpenResource={onOpenResource}
        onOpenNeed={onOpenNeed}
      />
    );

    fireEvent.press(screen.getByRole("button", { name: "Bike repair support" }));
    fireEvent.press(screen.getByRole("button", { name: "Help planting seedlings" }));

    expect(onOpenResource).toHaveBeenCalledWith(profile.resources![0]!.id);
    expect(onOpenNeed).toHaveBeenCalledWith(profile.needs![0]!.id);
  });

  it.each([
    { kind: "resource", title: "Bike repair support", id: profile.resources![0]!.id },
    { kind: "need", title: "Help planting seedlings", id: profile.needs![0]!.id }
  ])("navigates from the profile to $kind details and back without leaving the profile", ({ kind, title, id }) => {
    const detailScreen = kind === "resource" ? ResourceDetailScreen : NeedDetailScreen;
    (detailScreen as jest.Mock).mockImplementation((props: {
      resourceId?: string;
      needId?: string;
      currentAccountId: string | null;
      onBack: () => void;
    }) => (
      <View>
        <Text>{`${kind} details ${props.resourceId ?? props.needId}`}</Text>
        <Text>{props.currentAccountId}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Return to profile" onPress={props.onBack} />
      </View>
    ));
    const onBack = jest.fn();
    const screen = render(
      <AccountPublicProfileNavigator
        accountId={profile.accountId}
        currentAccountId="sender-account"
        profile={profile}
        onBack={onBack}
      />
    );

    fireEvent.press(screen.getByRole("button", { name: title }));
    expect(screen.getByText(`${kind} details ${id}`)).toBeTruthy();
    expect(screen.getByText("sender-account")).toBeTruthy();
    expect(screen.queryByTestId("account-public-profile-screen")).toBeNull();

    fireEvent.press(screen.getByRole("button", { name: "Return to profile" }));
    expect(screen.getByTestId("account-public-profile-screen")).toBeTruthy();
    expect(onBack).not.toHaveBeenCalled();

    act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
      { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
    ]));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("does not show a bio section when the profile has no bio", () => {
    const screen = render(
      <AccountPublicProfileScreen
        accountId={profile.accountId}
        profile={{ ...profile, bio: "  " }}
      />
    );

    fireEvent.press(screen.getByRole("button", { name: "More info" }));

    expect(screen.queryByText("Bio")).toBeNull();
    expect(screen.queryByText("No bio provided.")).toBeNull();
  });

  it("opens profile links from the public profile view", () => {
    const screen = render(
      <AccountPublicProfileScreen
        accountId={profile.accountId}
        profile={profile}
      />
    );

    fireEvent.press(screen.getByRole("button", { name: "More info" }));
    fireEvent.press(screen.getByRole("link", { name: "Website" }));

    expect(Linking.openURL).toHaveBeenCalledWith("https://example.com");
  });

  it("opens the gifting dialog from the public account identity row", () => {
    const screen = render(
      <PaperProvider>
        <AccountPublicProfileScreen accountId={profile.accountId} profile={profile} />
      </PaperProvider>
    );

    fireEvent.press(screen.getByRole("button", { name: "giftForm.title" }));
    expect(screen.getByLabelText("giftForm.amountLabel")).toBeTruthy();
    expect(screen.getByLabelText("giftForm.messageLabel")).toBeTruthy();
  });

  it.each([
    { authenticated: false, accountId: null },
    { authenticated: true, accountId: profile.accountId }
  ])("hides gifting for signed-out users and the account owner: %j", (session) => {
    (useCurrentAccount as jest.Mock).mockReturnValue(session);
    const screen = render(<AccountPublicProfileScreen accountId={profile.accountId} profile={profile} />);
    expect(screen.queryByRole("button", { name: "giftForm.title" })).toBeNull();
  });
});
