import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { PaperProvider } from "react-native-paper";
import { ResourceDetailScreen } from "../../src/screens/resources/ResourceDetailScreen";
import type { ResourceDetailItem } from "../../src/services/graphql/resources";
import { submitResourceBid } from "../../src/services/graphql/bids";
import { fetchPublicResourceWithState } from "../../src/services/graphql/resources";
import { fetchListingCampaign } from "../../src/services/graphql/listingCampaign";
import { apolloClient } from "../../src/services/graphql/client";
import { ApolloLink, Observable } from "@apollo/client";
import en from "../../src/i18n/locales/en/common.json";
import fr from "../../src/i18n/locales/fr/common.json";

jest.mock("../../src/assets/img/CHAT.svg", () => () => null);
jest.mock("../../src/assets/img/campaign.svg", () => () => null);
jest.mock("../../src/services/graphql/listingCampaign", () => ({ fetchListingCampaign: jest.fn() }));
jest.mock("../../src/screens/campaigns/CampaignPublicInfoScreen", () => ({
  CampaignPublicInfoScreen: ({ campaignId, onBack }: { campaignId: string; onBack: () => void }) =>
    require("react").createElement(require("react-native").Text, { onPress: onBack }, `Campaign page: ${campaignId}`)
}));
jest.mock("../../src/components/TokenAmount", () => ({ TokenAmount: () => null }));
jest.mock("../../src/services/realtime/useTokenBalance", () => ({ useTokenBalance: () => ({ balance: null, loading: false, error: null }) }));
jest.mock("../../src/services/graphql/resources", () => ({ fetchPublicResourceWithState: jest.fn() }));
jest.mock("../../src/services/graphql/bids", () => ({ submitResourceBid: jest.fn() }));

const resource: ResourceDetailItem = {
  id: "resource", title: "Tools", description: "Garden tools", creatorAccountId: "owner", creatorDisplayName: "Nora",
  creatorAvatarUrl: null, createdAt: "2026-10-10T12:00:00Z", expiresAt: null, isActive: true, isProduct: true,
  isService: false, canBeTakenAway: true, canBeDelivered: false, canBeExchanged: true, canBeGifted: false,
  locationLabel: "", latitude: null, longitude: null, defaultTokenAmount: 12, categoryLabels: ["Tools"], imageUrls: []
};

beforeEach(() => {
  (fetchListingCampaign as jest.Mock).mockReset().mockResolvedValue(null);
  (fetchPublicResourceWithState as jest.Mock).mockReset();
  (submitResourceBid as jest.Mock).mockReset();
});

function renderRemoteResource(language = "en", id = "resource", viewer: string | null = "owner") {
  const i18n = createInstance();
  void i18n.init({ lng: language, initAsync: false, defaultNS: "common", resources: { en: { common: en }, fr: { common: fr } } });
  const element = (resourceId: string, viewer: string | null = "owner") => (
    <I18nextProvider i18n={i18n}><PaperProvider>
      <ResourceDetailScreen resourceId={resourceId} currentAccountId={viewer} campaignBadge={null} tokenBalance={null} />
    </PaperProvider></I18nextProvider>
  );
  return { ...render(element(id, viewer)), element };
}

it.each([["en", "This listing has been deleted."], ["fr", "Cette annonce a été supprimée."]])(
  "shows only the deleted listing state in %s", async (language, message) => {
    (fetchPublicResourceWithState as jest.Mock).mockResolvedValue({ state: "DELETED", resource: null });
    const screen = renderRemoteResource(language);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(fetchPublicResourceWithState).toHaveBeenCalledWith("resource", "owner");
    expect(screen.queryByTestId("resource-detail-scroll")).toBeNull();
    expect(screen.queryByText("Tools")).toBeNull();
  }
);

it("keeps unavailable for a hidden listing", async () => {
  (fetchPublicResourceWithState as jest.Mock).mockResolvedValue({ state: "UNAVAILABLE", resource });
  const screen = renderRemoteResource();
  expect(await screen.findByText("This resource is not available anymore.")).toBeTruthy();
});

it("shows the owner's listing when the server says active", async () => {
  (fetchPublicResourceWithState as jest.Mock).mockResolvedValue({ state: "ACTIVE", resource });
  const screen = renderRemoteResource();
  expect(await screen.findByRole("header", { name: "Tools" })).toBeTruthy();
  expect(fetchPublicResourceWithState).toHaveBeenCalledWith("resource", "owner");
});

it("shows the authenticated owner's deleted resource with its archived banner", async () => {
  (fetchPublicResourceWithState as jest.Mock).mockResolvedValue({ state: "DELETED", resource: { ...resource, isActive: false } });
  const screen = renderRemoteResource();
  expect(await screen.findByRole("header", { name: "Tools" })).toBeTruthy();
  expect(screen.getByText("This resource is archived and shown for context.")).toBeTruthy();
  expect(screen.queryByText("This listing has been deleted.")).toBeNull();
});

it.each([null, "", "visitor"])("does not render deleted details for viewer %s even if the service returns them", async viewer => {
  (fetchPublicResourceWithState as jest.Mock).mockResolvedValue({ state: "DELETED", resource: { ...resource, isActive: false } });
  const screen = renderRemoteResource("en", "resource", viewer);
  expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
  expect(fetchPublicResourceWithState).toHaveBeenCalledWith("resource", viewer);
  expect(screen.queryByText("Tools")).toBeNull();
});

it("shows a server-permitted expired active resource to its owner but not to a visitor", async () => {
  const expired = { ...resource, expiresAt: "2000-01-01T00:00:00Z" };
  (fetchPublicResourceWithState as jest.Mock).mockResolvedValue({ state: "ACTIVE", resource: expired });
  const screen = renderRemoteResource();
  expect(await screen.findByRole("header", { name: "Tools" })).toBeTruthy();
  screen.rerender(screen.element("resource", "visitor"));
  expect(screen.queryByText("Tools")).toBeNull();
  expect(await screen.findByText("This resource is not available anymore.")).toBeTruthy();
});

it("does not render a deleted injected resource after the owner signs out", () => {
  const deleted = { ...resource, isActive: false };
  const i18n = createInstance();
  void i18n.init({ lng: "en", initAsync: false, defaultNS: "common", resources: { en: { common: en } } });
  const element = (viewer: string | null) => <I18nextProvider i18n={i18n}><PaperProvider>
    <ResourceDetailScreen resourceId="resource" resource={deleted} currentAccountId={viewer} campaignBadge={null} tokenBalance={null} />
  </PaperProvider></I18nextProvider>;
  const screen = render(element("owner"));
  expect(screen.getByRole("header", { name: "Tools" })).toBeTruthy();
  screen.rerender(element(null));
  expect(screen.queryByText("Tools")).toBeNull();
});

it("shows a retryable error when the state lookup fails", async () => {
  (fetchPublicResourceWithState as jest.Mock).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ state: "DELETED", resource: null });
  const screen = renderRemoteResource();
  expect(await screen.findByText("We could not load this resource.")).toBeTruthy();
  fireEvent.press(screen.getByLabelText("Retry"));
  expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
});

it("ignores a previous resource response after the id changes", async () => {
  let resolveFirst!: (value: { state: string; resource: ResourceDetailItem | null }) => void;
  (fetchPublicResourceWithState as jest.Mock).mockImplementation((id: string) => id === "first"
    ? new Promise((resolve) => { resolveFirst = resolve; }) : Promise.resolve({ state: "DELETED", resource: null }));
  const screen = renderRemoteResource("en", "first");
  screen.rerender(screen.element("second"));
  expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
  await act(async () => { resolveFirst({ state: "ACTIVE", resource }); });
  expect(screen.queryByText("Tools")).toBeNull();
  expect(fetchPublicResourceWithState).toHaveBeenCalledTimes(2);
});

it("hides an owner's listing immediately when the viewer changes", async () => {
  let resolveVisitor!: (value: { state: string; resource: ResourceDetailItem | null }) => void;
  (fetchPublicResourceWithState as jest.Mock).mockResolvedValueOnce({ state: "DELETED", resource: { ...resource, isActive: false } }).mockReturnValueOnce(new Promise((resolve) => { resolveVisitor = resolve; }));
  const screen = renderRemoteResource();
  expect(await screen.findByRole("header", { name: "Tools" })).toBeTruthy();
  screen.rerender(screen.element("resource", "visitor"));
  expect(screen.queryByTestId("resource-detail-scroll")).toBeNull();
  await act(async () => { resolveVisitor({ state: "DELETED", resource: null }); });
  expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
});

it("ignores a late deleted owner response after switching accounts", async () => {
  let resolveOwner!: (value: { state: string; resource: ResourceDetailItem | null }) => void;
  (fetchPublicResourceWithState as jest.Mock).mockReturnValueOnce(new Promise((resolve) => { resolveOwner = resolve; }))
    .mockResolvedValueOnce({ state: "DELETED", resource: null });
  const screen = renderRemoteResource();
  screen.rerender(screen.element("resource", "visitor"));
  expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
  await act(async () => { resolveOwner({ state: "DELETED", resource: { ...resource, isActive: false } }); });
  expect(screen.queryByText("Tools")).toBeNull();
  expect(screen.getByText("This listing has been deleted.")).toBeTruthy();
});

it("uses the real resource service to show deleted details only to the owner", async () => {
  const originalLink = apolloClient.link;
  const actual = jest.requireActual<typeof import("../../src/services/graphql/resources")>("../../src/services/graphql/resources");
  (fetchPublicResourceWithState as jest.Mock).mockImplementation(actual.fetchPublicResourceWithState);
  apolloClient.setLink(new ApolloLink(() => new Observable(observer => {
    observer.next({ data: { publicListingState: "DELETED", resourceById: {
      ...resource, isActive: false, canBeGiven: false, accountByCreatorAccountId: { id: "owner", displayName: "Nora", avatarUrl: null }
    } } });
    observer.complete();
  })));
  const screen = renderRemoteResource();
  try {
    expect(await screen.findByRole("header", { name: "Tools" })).toBeTruthy();
    expect(screen.getByText("This resource is archived and shown for context.")).toBeTruthy();
    screen.rerender(screen.element("resource", "admin"));
    expect(await screen.findByText("This listing has been deleted.")).toBeTruthy();
    expect(screen.queryByRole("header", { name: "Tools" })).toBeNull();
  } finally {
    screen.unmount();
    apolloClient.setLink(originalLink);
  }
});

it.each(["resource", "viewer"])("does not carry an open bid dialog across a %s change", async change => {
  (fetchPublicResourceWithState as jest.Mock).mockImplementation((id: string) => Promise.resolve({
    state: "ACTIVE", resource: { ...resource, id, title: id === "resource" ? "Tools" : "Other tools" }
  }));
  const screen = renderRemoteResource("en", "resource", "bidder");
  await screen.findByRole("header", { name: "Tools" });
  fireEvent.press(screen.getByRole("button", { name: "Make an offer" }));
  expect(await screen.findByText("Create bid")).toBeTruthy();
  screen.rerender(screen.element(change === "resource" ? "other" : "resource", change === "viewer" ? "bidder-2" : "bidder"));
  await screen.findByRole("header", { name: change === "resource" ? "Other tools" : "Tools" });
  expect(screen.queryByText("Create bid")).toBeNull();
  expect(submitResourceBid).not.toHaveBeenCalled();
});

it("does not keep a campaign open after switching resources", async () => {
  (fetchListingCampaign as jest.Mock).mockResolvedValue({ id: "campaign-1", title: "Community garden", startAt: "2000-01-01T00:00:00Z", endAt: "2100-01-01T00:00:00Z" });
  const i18n = createInstance();
  void i18n.init({ lng: "en", initAsync: false, defaultNS: "common", resources: { en: { common: en } } });
  const element = (item: ResourceDetailItem) => <I18nextProvider i18n={i18n}><PaperProvider>
    <ResourceDetailScreen resourceId={item.id} resource={item} currentAccountId="bidder" tokenBalance={20} />
  </PaperProvider></I18nextProvider>;
  const screen = render(element(resource));
  await screen.findByText("Community garden");
  fireEvent.press(screen.getByTestId("listing-campaign-badge"));
  expect(screen.getByText("Campaign page: campaign-1")).toBeTruthy();
  screen.rerender(element({ ...resource, id: "other", title: "Other tools" }));
  expect(screen.queryByText("Campaign page: campaign-1")).toBeNull();
  expect(screen.getByText("Other tools")).toBeTruthy();
});

it("does not submit an offer after the resource expires while the dialog is open", async () => {
  const now = Date.now();
  const clock = jest.spyOn(Date, "now").mockReturnValue(now);
  try {
    const screen = renderResource("en", { ...resource, expiresAt: new Date(now + 1000).toISOString() });
    fireEvent.press(screen.getByRole("button", { name: "Make an offer" }));
    expect(await screen.findByText("Create bid")).toBeTruthy();
    clock.mockReturnValue(now + 2000);
    fireEvent.press(screen.getByText("Send bid"));
    expect(submitResourceBid).not.toHaveBeenCalled();
    expect(screen.queryByText("Create bid")).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

function renderResource(language: string, item = resource) {
  const i18n = createInstance();
  void i18n.init({ lng: language, initAsync: false, defaultNS: "common", resources: { en: { common: en }, fr: { common: fr } } });
  return render(
    <I18nextProvider i18n={i18n}>
      <PaperProvider>
        <ResourceDetailScreen resourceId={item.id} resource={item} currentAccountId="bidder" tokenBalance={20} />
      </PaperProvider>
    </I18nextProvider>
  );
}

it("localizes the campaign badge before the description and expiration, and opens it", async () => {
  (fetchListingCampaign as jest.Mock).mockResolvedValue({ id: "campaign-1", title: "Jardin partagé", startAt: "2000-01-01T00:00:00Z", endAt: "2100-01-01T00:00:00Z" });
  const screen = renderResource("fr");
  await screen.findByText("Jardin partagé");
  expect(fetchListingCampaign).toHaveBeenCalledWith("resource", resource.id);
  const content = JSON.stringify(screen.toJSON());
  expect(content.indexOf("Participe à la campagne")).toBeLessThan(content.indexOf("Garden tools"));
  expect(content.indexOf("Garden tools")).toBeLessThan(content.indexOf("Expiration"));
  fireEvent.press(screen.getByTestId("listing-campaign-badge"));
  fireEvent.press(screen.getByText("Campaign page: campaign-1"));
  expect(await screen.findByText("Jardin partagé")).toBeTruthy();
});

it("renders French resource fields, bid form, and validation messages", async () => {
  const screen = renderResource("fr");
  expect(screen.getByText("Adresse")).toBeTruthy();
  expect(screen.getByText("Catégories")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Faire une offre" }));
  expect(await screen.findByText("Créer une offre")).toBeTruthy();
  expect(screen.getByLabelText("Montant en Topes")).toBeTruthy();
  expect(screen.getByLabelText("Valable pendant (heures)")).toBeTruthy();
  expect(screen.getByLabelText("Message (facultatif)")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Montant en Topes"), "0");
  fireEvent.press(screen.getByText("Envoyer"));
  expect(screen.getByText("Saisissez un montant valide en Topes.")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Montant en Topes"), "21");
  fireEvent.press(screen.getByText("Envoyer"));
  expect(screen.getByText("Vous ne pouvez pas proposer plus que votre solde (20).")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Montant en Topes"), "12");
  fireEvent.changeText(screen.getByLabelText("Valable pendant (heures)"), "49");
  fireEvent.press(screen.getByText("Envoyer"));
  expect(screen.getByText("La validité doit être comprise entre 1 et 48 heures.")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Valable pendant (heures)"), "12");
  (submitResourceBid as jest.Mock).mockResolvedValueOnce(undefined);
  fireEvent.press(screen.getByText("Envoyer"));
  await waitFor(() => expect(screen.getByText("Votre offre a été envoyée.")).toBeTruthy());
});

it.each([
  ["en", 5, "in 5 min"], ["fr", 5, "dans 5 min"],
  ["en", -5, "5 min ago"], ["fr", -5, "il y a 5 min"],
  ["en", 120, "in 2 h"], ["fr", 120, "dans 2 h"],
  ["en", -120, "2 h ago"], ["fr", -120, "il y a 2 h"],
  ["en", 1440, "in 1 day"], ["fr", 1440, "dans 1 jour"],
  ["en", -2880, "2 days ago"], ["fr", -2880, "il y a 2 jours"]
])("localizes relative expiration in %s for %i minutes", (language, minutes, expected) => {
  const now = Date.now();
  const screen = renderResource(language, { ...resource, expiresAt: new Date(now + minutes * 60_000).toISOString() });
  expect(screen.getByText(expected)).toBeTruthy();
});