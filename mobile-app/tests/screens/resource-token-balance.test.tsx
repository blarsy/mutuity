import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { Image } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { ResourceDetailScreen } from "../../src/screens/resources/ResourceDetailScreen";
import { ListingAuthContext } from "../../src/components/ListingAuthPrompt";
import type { ResourceDetailItem } from "../../src/services/graphql/resources";
import { useTokenBalance } from "../../src/services/realtime/useTokenBalance";
import { submitResourceBid } from "../../src/services/graphql/bids";
import enCommon from "../../src/i18n/locales/en/common.json";
import frCommon from "../../src/i18n/locales/fr/common.json";

const mockTranslate = (key: string, options?: Record<string, unknown>): string =>
  String(options?.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ""));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: mockTranslate, i18n: { language: "en" } }) }));
jest.mock("../../src/assets/img/CHAT.svg", () => () => null);
jest.mock("../../src/assets/img/CROSS.svg", () => () => null);
jest.mock("../../src/components/TokenAmount", () => ({ TokenAmount: () => null }));
jest.mock("../../src/services/realtime/useTokenBalance", () => ({ useTokenBalance: jest.fn() }));
jest.mock("../../src/services/graphql/resources", () => ({ fetchResourceById: jest.fn() }));
jest.mock("../../src/services/graphql/bids", () => ({ submitResourceBid: jest.fn() }));

const resource: ResourceDetailItem = {
  id: "resource", title: "Tools", description: "Garden tools", creatorAccountId: "owner", creatorDisplayName: "Nora",
  creatorAvatarUrl: null, createdAt: "2026-10-10T12:00:00Z", expiresAt: null, isActive: true, isProduct: true,
  isService: false, canBeTakenAway: true, canBeDelivered: false, canBeExchanged: true, canBeGifted: false,
  locationLabel: "", latitude: null, longitude: null, defaultTokenAmount: 12, categoryLabels: [], imageUrls: []
};
const wrapper = ({ children }: { children: React.ReactNode }) => <PaperProvider>{children}</PaperProvider>;
const props = { resourceId: resource.id, resource, currentAccountId: "bidder" };

beforeEach(() => {
  jest.resetAllMocks();
  (useTokenBalance as jest.Mock).mockReturnValue({ balance: 20, loading: false, error: null, refresh: jest.fn() });
  (submitResourceBid as jest.Mock).mockResolvedValue(undefined);
});

it("provides localized offer button labels", () => {
  expect(enCommon.makeOfferLabel).toBe("Make an offer");
  expect(frCommon.makeOfferLabel).toBe("Faire une offre");
});

it("shows the offer button to all non-owners of exchangeable resources", () => {
  const screen = render(<ResourceDetailScreen {...props} />, { wrapper });
  expect(screen.getByRole("button", { name: "Make an offer" })).toBeTruthy();

  screen.rerender(<ResourceDetailScreen {...props} currentAccountId="owner" />);
  expect(screen.queryByRole("button", { name: "Make an offer" })).toBeNull();

  screen.rerender(<ResourceDetailScreen {...props} currentAccountId={null} />);
  expect(screen.getByRole("button", { name: "Make an offer" })).toBeTruthy();

  screen.rerender(<ResourceDetailScreen {...props} resource={{ ...resource, canBeExchanged: false }} />);
  expect(screen.queryByRole("button", { name: "Make an offer" })).toBeNull();
});

it.each(["Chat", "Make an offer"])("gates guest %s with the shared login/register prompt", (action) => {
  const requestAuth = jest.fn();
  const onOpenResourceChat = jest.fn();
  const screen = render(
    <ListingAuthContext.Provider value={requestAuth}>
      <ResourceDetailScreen {...props} currentAccountId={null} onOpenResourceChat={onOpenResourceChat} />
    </ListingAuthContext.Provider>, { wrapper }
  );
  fireEvent.press(screen.getByRole("button", { name: action }));
  expect(screen.getByTestId("listing-auth-prompt")).toBeTruthy();
  expect(screen.queryByTestId("bid-token-amount-group")).toBeNull();
  expect(getByGestureTestId("edge-swipe-back").config.enabled).toBe(false);
  fireEvent.press(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByTestId("listing-auth-prompt")).toBeNull();
  expect(requestAuth).not.toHaveBeenCalled();
  fireEvent.press(screen.getByRole("button", { name: action }));
  fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
  expect(requestAuth).toHaveBeenLastCalledWith("login", { kind: "resource", id: resource.id });
  expect(screen.queryByTestId("listing-auth-prompt")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: action }));
  fireEvent.press(screen.getByRole("button", { name: "Create account" }));
  expect(requestAuth).toHaveBeenLastCalledWith("register", { kind: "resource", id: resource.id });
  expect(submitResourceBid).not.toHaveBeenCalled();
  expect(onOpenResourceChat).not.toHaveBeenCalled();
  expect(useTokenBalance).toHaveBeenLastCalledWith(null, false);
});

it("keeps guest chat visible even without a conversation callback", () => {
  const screen = render(<ResourceDetailScreen {...props} currentAccountId={null} />, { wrapper });
  fireEvent.press(screen.getByRole("button", { name: "Chat" }));
  expect(screen.getByTestId("listing-auth-prompt")).toBeTruthy();
});

it("keeps the back button outside the scrolling content", () => {
  const onBack = jest.fn();
  const screen = render(<ResourceDetailScreen {...props} onBack={onBack} />, { wrapper });
  const scroll = screen.getByTestId("resource-detail-scroll");

  expect(within(scroll).queryByLabelText("Back")).toBeNull();
  expect(within(scroll).getByText(resource.title)).toBeTruthy();
  fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y: 200 } } });
  fireEvent.press(screen.getByLabelText("Back"));
  expect(onBack).toHaveBeenCalledTimes(1);
});

it("uses the existing back callback for an edge swipe and suspends it for overlays", async () => {
  const onBack = jest.fn();
  const screen = render(<ResourceDetailScreen {...props} resource={{ ...resource, imageUrls: ["https://example.com/image.jpg"] }} onBack={onBack} />, { wrapper });
  const swipe = () => act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
    { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
  ]));

  fireEvent.press(screen.getByRole("button", { name: "Make an offer" }));
  swipe();
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText("Cancel"));
  fireEvent.press(screen.getByTestId("resource-detail-scroll").findByType(Image).parent!);
  swipe();
  expect(onBack).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText("Close"));
  await waitFor(() => expect(getByGestureTestId("edge-swipe-back").config.enabled).toBe(true));
  swipe();
  expect(onBack).toHaveBeenCalledTimes(1);
});

it("supports edge back in resource loading and error states", () => {
  const onBack = jest.fn();
  const screen = render(<ResourceDetailScreen {...props} loading onBack={onBack} />, { wrapper });
  const swipe = () => act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
    { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
  ]));
  swipe();
  screen.rerender(<ResourceDetailScreen {...props} errorMessage="offline" onBack={onBack} />);
  swipe();
  expect(onBack).toHaveBeenCalledTimes(2);
});

it("subscribes only while the bid dialog is open and validates the latest hook balance", async () => {
  const screen = render(<ResourceDetailScreen {...props} />, { wrapper });
  expect(useTokenBalance).toHaveBeenLastCalledWith("bidder", false);
  fireEvent.press(screen.getByRole("button", { name: "Make an offer" }));
  await screen.findByTestId("bid-token-balance");
  expect(useTokenBalance).toHaveBeenLastCalledWith("bidder", true);
  expect(screen.getByTestId("bid-token-balance")).toHaveTextContent("Available balance: 20");
  expect(screen.getByTestId("bid-token-amount-group")).toHaveStyle({ alignSelf: "center", width: "100%" });
  expect(screen.getByTestId("bid-token-balance")).toHaveStyle({ fontSize: 16, textAlign: "center" });
  const amountGroup = within(screen.getByTestId("bid-token-amount-group"));
  expect(amountGroup.getByText("Tope amount")).toHaveStyle({ textAlign: "center" });
  expect(amountGroup.getByLabelText("Tope amount")).toBeTruthy();
  expect(amountGroup.getByTestId("bid-token-balance")).toBeTruthy();
  expect(amountGroup.queryByLabelText("Valid for (hours)")).toBeNull();
  (useTokenBalance as jest.Mock).mockReturnValue({ balance: 5, loading: false, error: null, refresh: jest.fn() });
  screen.rerender(<ResourceDetailScreen {...props} />);
  expect(screen.getByTestId("bid-token-balance")).toHaveTextContent("Available balance: 5");
  fireEvent.press(screen.getByText("Send bid"));
  expect(screen.getByText("You cannot send more than your balance (5).")).toBeTruthy();
  expect(submitResourceBid).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText("Cancel"));
  await waitFor(() => expect(useTokenBalance).toHaveBeenLastCalledWith("bidder", false));
});

it("displays unknown/error as a dash rather than zero and defers balance enforcement to the server", async () => {
  (useTokenBalance as jest.Mock).mockReturnValue({ balance: null, loading: false, error: new Error("offline"), refresh: jest.fn() });
  const screen = render(<ResourceDetailScreen {...props} />, { wrapper });
  fireEvent.press(screen.getByRole("button", { name: "Make an offer" }));
  await screen.findByTestId("bid-token-balance");
  expect(screen.getByTestId("bid-token-balance")).toHaveTextContent("Available balance: —");
  expect(screen.getByText("We could not update your balance.")).toBeTruthy();
  await act(async () => { fireEvent.press(screen.getByText("Send bid")); });
  expect(submitResourceBid).toHaveBeenCalledWith({ resourceId: "resource", proposedTokenAmount: 12, validHours: 12, message: null });
  expect(useTokenBalance).toHaveBeenLastCalledWith("bidder", false);
});

it("keeps injected stories isolated and does not subscribe without an account", async () => {
  const screen = render(<ResourceDetailScreen {...props} tokenBalance={0} />, { wrapper });
  fireEvent.press(screen.getByRole("button", { name: "Make an offer" }));
  await screen.findByTestId("bid-token-balance");
  expect(screen.getByTestId("bid-token-balance")).toHaveTextContent("Available balance: 0");
  expect(useTokenBalance).toHaveBeenLastCalledWith("bidder", false);
  screen.rerender(<ResourceDetailScreen {...props} currentAccountId={null} tokenBalance={null} />);
  expect(useTokenBalance).toHaveBeenLastCalledWith(null, false);
});