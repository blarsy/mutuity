import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { PaperProvider } from "react-native-paper";
import { CampaignPublicInfoScreen } from "../../src/screens/campaigns/CampaignPublicInfoScreen";
import { ResourceDetailScreen } from "../../src/screens/resources/ResourceDetailScreen";
import { NeedDetailScreen } from "../../src/screens/needs/NeedDetailScreen";
import { fetchCampaignPublicListings } from "../../src/services/graphql/campaignPublicListings";
import { apolloClient } from "../../src/services/graphql/client";
import { CampaignModerationStatus } from "../../src/services/graphql/generated";
import { print } from "graphql";
import type { CampaignItem } from "../../src/services/graphql/campaigns";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { designTokens } from "../../src/theme/tokens";

jest.mock("../../src/assets/img/TOKENS.svg", () => "TokenSymbol");
jest.mock("../../src/screens/resources/ResourceDetailScreen", () => ({ ResourceDetailScreen: jest.fn(() => null) }));
jest.mock("../../src/screens/needs/NeedDetailScreen", () => ({ NeedDetailScreen: jest.fn(() => null) }));
jest.mock("../../src/navigation/AccountPublicProfileNavigator", () => ({ AccountPublicProfileNavigator: jest.fn(() => null) }));
jest.mock("../../src/services/graphql/campaignPublicListings", () => ({ fetchCampaignPublicListings: jest.fn() }));
jest.mock("../../src/services/graphql/client", () => ({ apolloClient: { query: jest.fn() } }));
jest.mock("react-i18next", () => {
  const t = (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key;
  return { useTranslation: () => ({ t, i18n: { language: "en" } }) };
});

const campaign: CampaignItem = {
  id: "c1", title: "Garden", theme: "Garden", description: "", imageUrl: null,
  startAt: "2026-01-01", endAt: "2099-01-01", airdropAt: "2027-01-01", createdAt: "2026-01-01",
  creatorAccountId: "owner", moderationStatus: CampaignModerationStatus.Approved,
  resourceCount: 0, needCount: 0, rewardsMultiplier: 5, airdropAmount: 3000
};
const listings = {
  resources: [{ id: "r1", title: "Tools", imageUrls: [], canBeGifted: true }],
  needs: [{ id: "n1", title: "Helpers", imageUrls: [], proposedTokenAmount: 20 }]
};

function renderScreen(id = "c1") {
  return render(<PaperProvider><CampaignPublicInfoScreen campaignId={id} campaign={campaign} currentAccountId="viewer" /></PaperProvider>);
}

describe("CampaignPublicInfoScreen listings", () => {
  beforeEach(() => {
    jest.mocked(fetchCampaignPublicListings).mockReset();
    jest.mocked(apolloClient.query).mockReset();
  });

  it("swipes back from the public campaign using its existing callback", async () => {
    jest.mocked(fetchCampaignPublicListings).mockResolvedValue({ resources: [], needs: [] });
    const onBack = jest.fn();
    render(<PaperProvider><CampaignPublicInfoScreen campaignId="c1" campaign={campaign} onBack={onBack} /></PaperProvider>);
    act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
      { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
    ]));
    expect(onBack).toHaveBeenCalledTimes(1);
    await act(async () => {});
  });

  it("loads public campaign information for an anonymous visitor", async () => {
    jest.mocked(apolloClient.query).mockResolvedValue({ data: { campaignById: campaign } });
    jest.mocked(fetchCampaignPublicListings).mockResolvedValue({ resources: [], needs: [] });
    const screen = render(<PaperProvider><CampaignPublicInfoScreen campaignId="c1" /></PaperProvider>);

    await screen.findByText("Garden");
    expect(screen.queryByText("We could not load this campaign.")).toBeNull();
    const request = jest.mocked(apolloClient.query).mock.calls[0]![0];
    expect(request.variables).toEqual({ id: "c1" });
    expect(print(request.query)).toContain("query PublicCampaignById");
    expect(print(request.query)).not.toContain("campaignResourcesByCampaignId");
    expect(print(request.query)).not.toContain("campaignNeedsByCampaignId");
  });

  it("shows both prominent metrics, the three dates, and the airdrop conditions", async () => {
    jest.mocked(fetchCampaignPublicListings).mockResolvedValue({ resources: [], needs: [] });
    const screen = renderScreen();
    expect(screen.getByText("Airdrop amount")).toBeTruthy();
    expect(screen.getByTestId("campaign-airdrop-amount")).toHaveTextContent("3000");
    expect(screen.getByText("Rewards multiplier")).toBeTruthy();
    expect(screen.getByTestId("campaign-rewards-multiplier")).toHaveTextContent("×5");
    expect(screen.getByText("Start")).toBeTruthy();
    expect(screen.getByText("Airdrop")).toBeTruthy();
    expect(screen.getByText("End")).toBeTruthy();
    const formatter = new Intl.DateTimeFormat("en", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    for (const date of [campaign.startAt, campaign.airdropAt, campaign.endAt]) {
      expect(screen.getByText(formatter.format(new Date(date)))).toBeTruthy();
    }
    expect(screen.getByText("Conditions")).toBeTruthy();
    expect(screen.getByTestId("campaign-airdrop-condition")).toHaveTextContent("Airdrop: Have 2 listings approved by the campaign creator at the time of airdrop.");
    expect(screen.getByTestId("campaign-rewards-condition")).toHaveTextContent("Rewards multiplier: Create a resource or need during the campaign and have it approved by the campaign creator before the campaign ends. Only rewards due during the campaign are multiplied.");
    await act(async () => {});
  });

  it("updates elapsed milestone dots at each date and when the campaign changes", async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      jest.mocked(fetchCampaignPublicListings).mockResolvedValue({ resources: [], needs: [] });
      const timedCampaign = {
        ...campaign,
        startAt: "2026-01-01T00:00:00Z",
        airdropAt: "2026-01-01T00:00:10Z",
        endAt: "2026-01-01T00:00:20Z"
      };
      const screen = render(<PaperProvider><CampaignPublicInfoScreen campaignId="c1" campaign={timedCampaign} /></PaperProvider>);
      const dotColor = (key: string) => StyleSheet.flatten(screen.getByTestId(`campaign-timeline-dot-${key}`).props.style).backgroundColor;
      expect(dotColor("startAt")).toBe(designTokens.colors.primary);
      expect(dotColor("airdropAt")).toBe("white");
      expect(dotColor("endAt")).toBe("white");
      expect(screen.getByLabelText(/^Start, .*Elapsed$/)).toBeTruthy();
      expect(screen.getByLabelText(/^Airdrop, .*Upcoming$/)).toBeTruthy();
      act(() => jest.advanceTimersByTime(10_000));
      expect(dotColor("airdropAt")).toBe(designTokens.colors.primary);
      expect(screen.getByLabelText(/^Airdrop, .*Elapsed$/)).toBeTruthy();
      expect(dotColor("endAt")).toBe("white");
      act(() => jest.advanceTimersByTime(10_000));
      expect(dotColor("endAt")).toBe(designTokens.colors.primary);
      screen.rerender(<PaperProvider><CampaignPublicInfoScreen campaignId="c2" campaign={{ ...timedCampaign, startAt: "2030-01-01", airdropAt: "invalid", endAt: "2030-02-01" }} /></PaperProvider>);
      expect(dotColor("startAt")).toBe("white");
      expect(dotColor("airdropAt")).toBe("white");
      expect(dotColor("endAt")).toBe("white");
      await act(async () => {});
      screen.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(["resource", "need"] as const)("shows listings and opens and returns from a %s", async (kind) => {
    jest.mocked(fetchCampaignPublicListings).mockResolvedValue(listings);
    const screen = renderScreen();
    await screen.findByText("Tools");
    expect(screen.getByText("Helpers")).toBeTruthy();
    fireEvent.press(screen.getByTestId(`${kind}-card-${kind === "resource" ? "r1" : "n1"}`));
    const detail = kind === "resource" ? screen.UNSAFE_getByType(ResourceDetailScreen) : screen.UNSAFE_getByType(NeedDetailScreen);
    expect(detail.props).toMatchObject({ [kind === "resource" ? "resourceId" : "needId"]: kind === "resource" ? "r1" : "n1", currentAccountId: "viewer" });
    fireEvent(detail, "back");
    expect(screen.getByText("Tools")).toBeTruthy();
  });

  it("does not show empty headings or an empty-state message", async () => {
    jest.mocked(fetchCampaignPublicListings).mockResolvedValue({ resources: [], needs: [] });
    const screen = renderScreen();
    await waitFor(() => expect(fetchCampaignPublicListings).toHaveBeenCalledWith("c1"));
    expect(screen.queryByText("Resources")).toBeNull();
    expect(screen.queryByText("Needs")).toBeNull();
    expect(screen.queryByText("We could not load the campaign listings.")).toBeNull();
  });

  it("shows only a populated section", async () => {
    jest.mocked(fetchCampaignPublicListings).mockResolvedValue({ resources: [], needs: listings.needs });
    const screen = renderScreen();
    await screen.findByText("Helpers");
    expect(screen.getByText("Needs")).toBeTruthy();
    expect(screen.queryByText("Resources")).toBeNull();
  });

  it("offers retry when loading listings fails", async () => {
    jest.mocked(fetchCampaignPublicListings).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(listings);
    const screen = renderScreen();
    await screen.findByText("We could not load the campaign listings.");
    fireEvent.press(screen.getByLabelText("retry"));
    await screen.findByText("Tools");
    expect(fetchCampaignPublicListings).toHaveBeenCalledTimes(2);
  });

  it("ignores a previous campaign's late response", async () => {
    let resolveFirst!: (value: typeof listings) => void;
    jest.mocked(fetchCampaignPublicListings).mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ resources: [], needs: [] });
    const screen = renderScreen();
    screen.rerender(<PaperProvider><CampaignPublicInfoScreen campaignId="c2" campaign={campaign} /></PaperProvider>);
    await waitFor(() => expect(fetchCampaignPublicListings).toHaveBeenCalledWith("c2"));
    await act(async () => { resolveFirst(listings); });
    expect(screen.queryByText("Tools")).toBeNull();
  });
});