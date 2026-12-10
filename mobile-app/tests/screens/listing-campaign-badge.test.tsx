import React from "react";
import { act, render, screen } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { ListingCampaignBadge } from "../../src/components/ListingCampaignBadge";
import { fetchListingCampaign } from "../../src/services/graphql/listingCampaign";
import "../../src/i18n";

jest.mock("../../src/assets/img/campaign.svg", () => () => null);
jest.mock("../../src/services/graphql/listingCampaign", () => ({ fetchListingCampaign: jest.fn() }));

const fetchCampaign = fetchListingCampaign as jest.Mock;
const campaign = { id: "campaign", title: "Garden", startAt: "2026-06-01T00:00:00Z", endAt: "2026-06-01T00:00:30Z" };

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-06-01T00:00:00Z"));
  fetchCampaign.mockReset();
});
afterEach(() => { jest.useRealTimers(); });

it("hides an expired campaign even if the periodic refresh never resolves", async () => {
  fetchCampaign.mockResolvedValueOnce(campaign).mockImplementation(() => new Promise(() => {}));
  render(<PaperProvider><ListingCampaignBadge kind="need" listingId="need" onOpenCampaign={jest.fn()} /></PaperProvider>);
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByText("Garden")).toBeTruthy();
  act(() => { jest.advanceTimersByTime(30_000); });
  expect(screen.queryByText("Garden")).toBeNull();
  expect(fetchCampaign).toHaveBeenCalledTimes(2);
});

it("ignores a late response for a previous listing", async () => {
  let resolveFirst!: (value: typeof campaign) => void;
  fetchCampaign.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; })).mockResolvedValueOnce(null);
  const view = render(<PaperProvider><ListingCampaignBadge kind="need" listingId="first" onOpenCampaign={jest.fn()} /></PaperProvider>);
  view.rerender(<PaperProvider><ListingCampaignBadge kind="need" listingId="second" onOpenCampaign={jest.fn()} /></PaperProvider>);
  await act(async () => { resolveFirst(campaign); await Promise.resolve(); });
  expect(screen.queryByText("Garden")).toBeNull();
});