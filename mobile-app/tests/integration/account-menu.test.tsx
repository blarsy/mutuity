import React from "react";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { AppNavigator, MyHubScreen } from "../../src/navigation/AppNavigator";
import type { MyHubSection } from "../../src/screens/hub/MyHubDashboardScreen";
import { designTokens } from "../../src/theme/tokens";
import { appFontFamilies } from "../../src/theme/fonts";
import { useTokenBalance } from "../../src/services/realtime/useTokenBalance";
import { fetchNeedForEdit } from "../../src/services/graphql/needs";
import { fetchResourceForEdit } from "../../src/services/graphql/resources";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

const mockSignOut = jest.fn().mockResolvedValue(undefined);
const mockNavigate = jest.fn();
const mockEditorModel = jest.fn();
const mockAccountId = "11111111-1111-4111-8111-111111111111";
let mockGuest = false;
const mockSignIn = jest.fn().mockImplementation(async () => { mockGuest = false; });

function mockSpoke(title: string, props: any) {
  const React = require("react");
  const { View, Button } = require("react-native");
  const { MyHubScreenHeader } = require("../../src/components/MyHubScreenHeader");
  return React.createElement(View, null,
    React.createElement(MyHubScreenHeader, { title, onBackToHub: props.onBackToHub }),
    props.onAddResource ? React.createElement(Button, { title: "Add resource", onPress: props.onAddResource }) : null,
    props.onOpenResource ? React.createElement(Button, { title: "Open deleted resource", onPress: () => props.onOpenResource("resource-1") }) : null,
    props.onOpenNeed ? React.createElement(Button, { title: "Open deleted need", onPress: () => props.onOpenNeed("need-1") }) : null,
    props.onGoToOpportunity ? React.createElement(Button, { title: "Resource opportunity", onPress: () => props.onGoToOpportunity("resourceFirstImage") }) : null);
}

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key, i18n: { language: "en" } })
}));
jest.mock("../../src/assets/img/TOKENS.svg", () => () => null);
jest.mock("../../src/services/realtime/useTokenBalance", () => ({
  useTokenBalance: jest.fn(),
  TokenBalanceProvider: ({ children }: { children: React.ReactNode }) => children
}));
jest.mock("../../src/i18n", () => ({ __esModule: true, default: {} }));
jest.mock("../../src/services/auth/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({ signIn: mockSignIn, signOut: mockSignOut })
}));
jest.mock("../../src/services/auth/useCurrentAccount", () => ({
  useCurrentAccount: () => ({ authenticated: !mockGuest, loading: false, accountId: mockGuest ? null : mockAccountId, displayName: "Alice", avatarUrl: null })
}));
jest.mock("../../src/services/realtime/accountEvents", () => ({
  AccountEventSubscriptionProvider: ({ children }: { children: React.ReactNode }) => children,
  subscribeToAccountEvents: () => ({ unsubscribe: jest.fn() })
}));
jest.mock("../../src/services/realtime/useUnreadNotificationsCount", () => ({ useUnreadNotificationsCount: () => ({ count: 0 }) }));
jest.mock("../../src/services/graphql/chat", () => ({
  fetchChatConversations: jest.fn().mockResolvedValue([]), fetchUnreadChatConversationCount: jest.fn().mockResolvedValue(0)
}));
jest.mock("../../src/services/app/versionGate", () => ({
  fetchAppVersionFloor: jest.fn().mockResolvedValue(null), getCurrentAppVersion: () => "999.0.0"
}));
jest.mock("../../src/services/graphql/appVersionPolicy", () => ({ fetchAppVersionPolicyViaGraphql: jest.fn().mockResolvedValue(null) }));
jest.mock("../../src/navigation/US2Navigator", () => ({ US2ExploreScreen: ({ pendingPublicDestination, currentAccountId }: any) => {
  const React = require("react");
  const { View, Button, Text } = require("react-native");
  const { ListingAuthContext } = require("../../src/components/ListingAuthPrompt");
  const requestAuth = React.useContext(ListingAuthContext);
  return React.createElement(View, null,
    React.createElement(Button, { title: "Listing login", onPress: () => requestAuth("login", { kind: "need", id: "need-1" }) }),
    React.createElement(Button, { title: "Listing register", onPress: () => requestAuth("register", { kind: "resource", id: "resource-1" }) }),
    pendingPublicDestination ? React.createElement(Text, null, `${currentAccountId ? "Signed in" : "Guest"} listing: ${pendingPublicDestination.kind}/${pendingPublicDestination.id}`) : null);
} }));
jest.mock("../../src/services/graphql/auth", () => ({
  authenticateWithPassword: jest.fn().mockResolvedValue({ sessionToken: "session", accountId: "account" }),
  registerWithPassword: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../src/screens/auth/LoginScreen", () => ({ LoginScreen: ({ onSubmit, onDismiss }: any) => {
  const React = require("react");
  const { View, Button } = require("react-native");
  return React.createElement(View, null,
    React.createElement(Button, { title: "Complete listing login", onPress: () => onSubmit({ email: "guest@example.com", password: "password" }) }),
    React.createElement(Button, { title: "Dismiss listing auth", onPress: onDismiss }));
} }));
jest.mock("../../src/screens/auth/RegisterScreen", () => ({ RegisterScreen: ({ onSubmit, onDismiss }: any) => {
  const React = require("react");
  const { View, Button } = require("react-native");
  return React.createElement(View, null,
    React.createElement(Button, { title: "Complete listing register", onPress: () => onSubmit({ fullName: "Guest", email: "guest@example.com", password: "password", confirmPassword: "password" }) }),
    React.createElement(Button, { title: "Dismiss listing auth", onPress: onDismiss }));
} }));
jest.mock("../../src/navigation/US3Navigator", () => ({ US3Navigator: () => null }));
jest.mock("../../src/navigation/AccountPublicProfileNavigator", () => ({ AccountPublicProfileNavigator: () => null }));
jest.mock("../../src/screens/profile/MyProfileScreen", () => ({
  MyProfileScreen: (props: any) => mockSpoke("Profile screen", props)
}));
jest.mock("../../src/screens/profile/MyPreferencesScreen", () => ({
  MyPreferencesScreen: (props: any) => mockSpoke("Preferences screen", props)
}));
jest.mock("../../src/screens/economics/MyEconomicsScreen", () => ({
  MyEconomicsScreen: (props: any) => mockSpoke("Economics screen", props)
}));
jest.mock("../../src/screens/resources/MyResourcesScreen", () => ({
  MyResourcesScreen: (props: any) => mockSpoke("Resources screen", props)
}));
jest.mock("../../src/screens/needs/MyNeedsScreen", () => ({
  MyNeedsScreen: (props: any) => mockSpoke("Needs screen", props)
}));
jest.mock("../../src/screens/needs/NeedDetailScreen", () => ({ NeedDetailScreen: ({ needId, onBack }: any) => {
  const React = require("react"); const { Button } = require("react-native");
  return React.createElement(Button, { title: `Need detail ${needId}`, onPress: onBack });
} }));
jest.mock("../../src/screens/resources/ResourceDetailScreen", () => ({ ResourceDetailScreen: ({ resourceId, onBack }: any) => {
  const React = require("react"); const { Button } = require("react-native");
  return React.createElement(Button, { title: `Resource detail ${resourceId}`, onPress: onBack });
} }));
jest.mock("../../src/screens/bids/ReceivedBidsScreen", () => ({
  ReceivedBidsScreen: (props: any) => mockSpoke("Received bids screen", props)
}));
jest.mock("../../src/screens/bids/SentBidsScreen", () => ({
  SentBidsScreen: (props: any) => mockSpoke("Sent bids screen", props)
}));
jest.mock("../../src/screens/claims/MyClaimsScreen", () => ({
  MyClaimsScreen: (props: any) => mockSpoke(`${props.direction} claims screen`, props)
}));
jest.mock("../../src/screens/resources/EditResourceScreen", () => ({
  EditResourceScreen: ({ onBack, initialResource }: { onBack: () => void; initialResource: unknown }) => {
    mockEditorModel(initialResource);
    const React = require("react");
    const { View, Text, Button } = require("react-native");
    return React.createElement(View, null,
      React.createElement(Text, null, "Edit resource screen"),
      React.createElement(Button, { title: "Cancel editor", onPress: onBack }));
  }
}));
jest.mock("../../src/screens/needs/EditNeedScreen", () => ({
  EditNeedScreen: ({ initialNeed }: { initialNeed: unknown }) => {
    mockEditorModel(initialNeed);
    const React = require("react");
    return React.createElement(require("react-native").Text, null, "Edit need screen");
  }
}));
jest.mock("../../src/services/graphql/needs", () => ({ fetchNeedForEdit: jest.fn() }));
jest.mock("../../src/services/graphql/resources", () => ({ fetchResourceForEdit: jest.fn() }));
jest.mock("react-native-paper", () => {
  const actual = jest.requireActual("react-native-paper");
  const React = require("react");
  const { View, Pressable, Text } = require("react-native");
  // Keep the menu visibility/press contract without native portal measurement.
  const Menu = ({ visible, anchor, children, contentStyle }: any) =>
    React.createElement(View, null, anchor, visible ? React.createElement(View, { testID: "account-menu", style: contentStyle }, children) : null);
  Menu.Item = ({ title, onPress, style, titleStyle }: any) =>
    React.createElement(Pressable, { accessibilityRole: "button", accessibilityLabel: title, onPress, style }, React.createElement(Text, { style: titleStyle }, title));
  return { ...actual, Menu, Portal: ({ children }: any) => children, Snackbar: () => null };
});
jest.mock("@react-navigation/native", () => {
  const React = require("react");
  return {
    DefaultTheme: { colors: {} },
    NavigationContainer: React.forwardRef(({ children }: any, _ref: unknown) => children),
    useNavigationContainerRef: () => React.useRef({ navigate: mockNavigate })
  };
});
jest.mock("@react-navigation/bottom-tabs", () => {
  const React = require("react");
  return { createBottomTabNavigator: () => ({
    Navigator: ({ children, initialRouteName }: any) => React.Children.toArray(children).filter((child: any) => child.props.name === (mockGuest ? "Explore" : initialRouteName)),
    Screen: ({ children }: any) => children()
  }) };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGuest = false;
  jest.mocked(useTokenBalance).mockReturnValue({ balance: 3115, loading: false, error: null, refresh: jest.fn() });
});

it.each([
  ["myNeeds", "Open deleted need", "Need detail need-1", "Needs screen"],
  ["myResources", "Open deleted resource", "Resource detail resource-1", "Resources screen"]
])("opens deleted listing detail from %s and returns to the list", (section, open, detail, list) => {
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} />);
  fireEvent.press(screen.getByTestId(`my-hub-section-${section}`));
  fireEvent.press(screen.getByText(open));
  expect(screen.getByText(detail)).toBeTruthy();
  fireEvent.press(screen.getByText(detail));
  expect(screen.getByText(list)).toBeTruthy();
});

it.each([
  ["login", "need/need-1"],
  ["register", "resource/resource-1"]
])("returns to the same listing after guest %s and after cancelling auth", async (entry, destination) => {
  mockGuest = true;
  const screen = render(<AppNavigator />);
  fireEvent.press(await screen.findByText(`Listing ${entry}`));
  fireEvent.press(await screen.findByText("Dismiss listing auth"));
  expect(await screen.findByText(`Guest listing: ${destination}`)).toBeTruthy();
  fireEvent.press(screen.getByText(`Listing ${entry}`));
  await act(async () => { fireEvent.press(screen.getByText(`Complete listing ${entry}`)); });
  expect(await screen.findByText(`Signed in listing: ${destination}`)).toBeTruthy();
  expect(mockSignIn).toHaveBeenCalledWith("session", "account");
});

it("shows the app-wide read-only balance without toggling its subscription with the menu", () => {
  const screen = render(<AppNavigator />);
  expect(useTokenBalance).toHaveBeenLastCalledWith(mockAccountId, true);
  fireEvent.press(screen.getByLabelText("Account"));
  expect(useTokenBalance).toHaveBeenLastCalledWith(mockAccountId, true);
  const menu = within(screen.getByTestId("account-menu"));
  expect(menu.getByText("Token balance")).toBeTruthy();
  expect(menu.getByTestId("account-menu-token-balance")).toHaveTextContent("3,115");
  expect(menu.getAllByRole("button").map(button => button.props.accessibilityLabel))
    .toEqual(["Open contribution", "Profile", "Contribution", "Preferences", "Log out"]);
  fireEvent.press(menu.getByTestId("account-menu-token-balance"));
  expect(screen.getByTestId("account-menu")).toBeTruthy();
  expect(mockNavigate).not.toHaveBeenCalled();

  jest.mocked(useTokenBalance).mockReturnValue({ balance: 0, loading: false, error: null, refresh: jest.fn() });
  screen.rerender(<AppNavigator />);
  expect(menu.getByTestId("account-menu-token-balance")).toHaveTextContent("0");
  fireEvent.press(menu.getByRole("button", { name: "Profile" }));
  expect(useTokenBalance).toHaveBeenLastCalledWith(mockAccountId, true);
});

it("does not invent a zero balance when offline", () => {
  jest.mocked(useTokenBalance).mockReturnValue({ balance: null, loading: false, error: new Error("offline"), refresh: jest.fn() });
  const screen = render(<AppNavigator />);
  fireEvent.press(screen.getByLabelText("Account"));
  expect(screen.getByTestId("account-menu-token-balance")).toHaveTextContent("—");
  expect(screen.getByText("We could not update your balance.")).toBeTruthy();
});

it.each([
  ["Profile", "Profile screen"],
  ["Contribution", "Economics screen"],
  ["Open contribution", "Economics screen"],
  ["Preferences", "Preferences screen"]
])("opens %s in My Hub and dismisses the menu", async (label, destination) => {
  const screen = render(<AppNavigator />);
  fireEvent.press(screen.getByLabelText("Account"));
  expect(screen.getByTestId("account-menu")).toHaveStyle({ backgroundColor: designTokens.colors.secondary });
  for (const title of ["Profile", "Contribution", "Preferences", "Log out"]) {
    expect(screen.getByRole("button", { name: title })).toHaveStyle({ backgroundColor: designTokens.colors.secondary });
    expect(screen.getByText(title)).toHaveStyle({ color: "#000000", fontFamily: appFontFamilies.general });
  }
  fireEvent.press(screen.getByRole("button", { name: label }));
  await waitFor(() => expect(screen.getByText(destination)).toBeTruthy());
  expect(mockNavigate).toHaveBeenCalledWith("MyHub");
  expect(screen.queryByTestId("account-menu")).toBeNull();
  expect(screen.queryByLabelText("Close drawer")).toBeNull();
});

it("leaves a nested My Hub editor when selecting another account shortcut", async () => {
  const screen = render(<AppNavigator />);
  fireEvent.press(screen.getByLabelText("Account"));
  fireEvent.press(screen.getByRole("button", { name: "Profile" }));
  await waitFor(() => expect(screen.getByText("Profile screen")).toBeTruthy());
  fireEvent.press(screen.getByTestId("my-hub-back-button"));
  fireEvent.press(screen.getByTestId("my-hub-section-myResources"));
  fireEvent.press(screen.getByText("Add resource"));
  expect(screen.getByText("Edit resource screen")).toBeTruthy();
  fireEvent.press(screen.getByLabelText("Account"));
  fireEvent.press(screen.getByRole("button", { name: "Preferences" }));
  await waitFor(() => expect(screen.getByText("Preferences screen")).toBeTruthy());
  expect(screen.queryByText("Edit resource screen")).toBeNull();
});

it("preserves logout", async () => {
  const screen = render(<AppNavigator />);
  fireEvent.press(screen.getByLabelText("Account"));
  fireEvent.press(screen.getByRole("button", { name: "Log out" }));
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
  expect(screen.queryByTestId("account-menu")).toBeNull();
});

describe("notification owner-editor navigation", () => {
  it.each(["need", "resource"] as const)("loads an older active %s editor by ID, outside the owner list's first page", async kind => {
    const fetchListing = (kind === "need" ? fetchNeedForEdit : fetchResourceForEdit) as jest.Mock;
    const model = { id: "listing-123", creatorAccountId: mockAccountId, createdAt: "2020-01-01", isActive: true,
      categoryCodes: [3, 8], campaignId: "campaign-1", campaignRelation: { status: "REJECTED", rejectionNote: "Clarify" } };
    fetchListing.mockResolvedValue(model);
    const consume = jest.fn();
    const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} pendingSection={{
      section: kind === "need" ? "myNeeds" : "myResources", editListing: { kind, id: "listing-123" }
    }} onConsumePendingSection={consume} />);
    await waitFor(() => expect(screen.getByText(`Edit ${kind} screen`)).toBeTruthy());
    expect(fetchListing).toHaveBeenCalledWith("listing-123", mockAccountId);
    expect(mockEditorModel).toHaveBeenLastCalledWith(model);
    expect(consume).toHaveBeenCalledTimes(1);
  });

  it.each(["need", "resource"] as const)("opens a deleted %s from a notification in read-only detail", async kind => {
    const fetchListing = (kind === "need" ? fetchNeedForEdit : fetchResourceForEdit) as jest.Mock;
    fetchListing.mockResolvedValue({ id: "listing-123", creatorAccountId: mockAccountId, isActive: false });
    const consume = jest.fn();
    const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} pendingSection={{
      section: kind === "need" ? "myNeeds" : "myResources", editListing: { kind, id: "listing-123" }
    }} onConsumePendingSection={consume} />);
    await waitFor(() => expect(screen.getByText(`${kind === "need" ? "Need" : "Resource"} detail listing-123`)).toBeTruthy());
    expect(screen.queryByText(`Edit ${kind} screen`)).toBeNull();
    expect(consume).toHaveBeenCalledTimes(1);
  });

  it.each(["need", "resource"] as const)("does not open an unavailable or non-owned %s", async kind => {
    const fetchListing = (kind === "need" ? fetchNeedForEdit : fetchResourceForEdit) as jest.Mock;
    fetchListing.mockResolvedValue(null);
    const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} pendingSection={{
      section: kind === "need" ? "myNeeds" : "myResources", editListing: { kind, id: "listing-123" }
    }} onConsumePendingSection={jest.fn()} />);
    await waitFor(() => expect(screen.getByText("notificationsDeepLinkError")).toBeTruthy());
    expect(screen.queryByText(`Edit ${kind} screen`)).toBeNull();
  });

  it("handles an offline editor lookup without opening a public listing", async () => {
    (fetchResourceForEdit as jest.Mock).mockRejectedValue(new Error("offline"));
    const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} pendingSection={{
      section: "myResources", editListing: { kind: "resource", id: "listing-123" }
    }} onConsumePendingSection={jest.fn()} />);
    await waitFor(() => expect(screen.getByText("notificationsDeepLinkError")).toBeTruthy());
    expect(screen.queryByText("Edit resource screen")).toBeNull();
  });

  it.each(["need", "resource"] as const)("ignores a late %s lookup after navigating to another spoke", async kind => {
    let resolve!: (value: unknown) => void;
    const fetchListing = (kind === "need" ? fetchNeedForEdit : fetchResourceForEdit) as jest.Mock;
    fetchListing.mockReturnValue(new Promise(value => { resolve = value; }));
    const consume = jest.fn();
    const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} pendingSection={{
      section: kind === "need" ? "myNeeds" : "myResources", editListing: { kind, id: "listing-123" }
    }} onConsumePendingSection={consume} />);
    screen.rerender(<MyHubScreen authenticated onRequestAuth={jest.fn()} pendingSection={{ section: "preferences" }} onConsumePendingSection={consume} />);
    await act(async () => { resolve({ id: "listing-123" }); });
    expect(screen.getByText("Preferences screen")).toBeTruthy();
    expect(mockEditorModel).not.toHaveBeenCalled();
    expect(consume).toHaveBeenCalledTimes(1);
  });
});

const sections: Array<[MyHubSection, string]> = [
  ["myResources", "Resources screen"],
  ["receivedBids", "Received bids screen"],
  ["sentBids", "Sent bids screen"],
  ["myNeeds", "Needs screen"],
  ["receivedClaims", "received claims screen"],
  ["sentClaims", "sent claims screen"],
  ["profile", "Profile screen"],
  ["preferences", "Preferences screen"],
  ["contribution", "Economics screen"]
];

function swipeBack(): void {
  act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
    { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
  ]));
}

it.each(sections)("swipes back from %s to the My Hub dashboard", (section, title) => {
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} />);
  fireEvent.press(screen.getByTestId(`my-hub-section-${section}`));
  expect(screen.getByText(title)).toBeTruthy();
  swipeBack();
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
});

it("swipes back from a listing editor to its section and then to My Hub", () => {
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} />);
  fireEvent.press(screen.getByTestId("my-hub-section-myResources"));
  fireEvent.press(screen.getByText("Add resource"));
  expect(screen.getByText("Edit resource screen")).toBeTruthy();
  swipeBack();
  expect(screen.getByText("Resources screen")).toBeTruthy();
  swipeBack();
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
});

it("swipes back from Support to the main navigation", () => {
  const screen = render(<AppNavigator />);
  fireEvent.press(screen.getByLabelText("Support"));
  expect(screen.getByTestId("support-screen")).toBeTruthy();
  swipeBack();
  expect(screen.queryByTestId("support-screen")).toBeNull();
});

it.each(sections)("opens %s directly from the dashboard and returns to Hub", (section, title) => {
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} />);
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
  expect(screen.queryByText("myHubDashboardIntro")).toBeNull();
  for (const [key] of sections) {
    expect(screen.getByTestId(`my-hub-section-${key}`)).toHaveStyle({ width: 100, height: 100 });
  }
  for (const group of ["Resources", "Needs", "Account"]) {
    expect(within(screen.getByTestId(`myHub${group}Group`)).getAllByRole("button")).toHaveLength(3);
  }
  fireEvent.press(screen.getByTestId(`my-hub-section-${section}`));
  expect(screen.getByRole("header", { name: title })).toBeTruthy();
  expect(screen.queryByTestId("my-hub-dashboard")).toBeNull();
  expect(screen.queryByTestId("my-hub-drawer-open-button")).toBeNull();
  fireEvent.press(screen.getByRole("button", { name: "myHubBack" }));
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
  expect(screen.queryByText(title)).toBeNull();
});

it("keeps editor back within its spoke, then returns to Hub", () => {
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} />);
  fireEvent.press(screen.getByTestId("my-hub-section-myResources"));
  fireEvent.press(screen.getByText("Add resource"));
  fireEvent.press(screen.getByText("Cancel editor"));
  expect(screen.getByText("Resources screen")).toBeTruthy();
  fireEvent.press(screen.getByTestId("my-hub-back-button"));
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
});

it("opens a pending notification destination and can return to Hub", () => {
  const consumed = jest.fn();
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()}
    pendingSection={{ section: "receivedClaims" }} onConsumePendingSection={consumed} />);
  expect(screen.getByText("received claims screen")).toBeTruthy();
  expect(consumed).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByTestId("my-hub-back-button"));
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
});

it("preserves contribution opportunity shortcuts without a drawer", () => {
  const screen = render(<MyHubScreen authenticated onRequestAuth={jest.fn()} />);
  fireEvent.press(screen.getByTestId("my-hub-section-contribution"));
  fireEvent.press(screen.getByText("Resource opportunity"));
  expect(screen.getByText("Resources screen")).toBeTruthy();
  fireEvent.press(screen.getByTestId("my-hub-back-button"));
  expect(screen.getByTestId("my-hub-dashboard")).toBeTruthy();
});

it.each([
  { injectedLoading: true },
  { injectedErrorMessage: "Unable to load resources" }
])("keeps the real resource screen's back button available in state %j", (state) => {
  const { MyResourcesScreen: RealMyResourcesScreen } = jest.requireActual("../../src/screens/resources/MyResourcesScreen");
  const back = jest.fn();
  const screen = render(<RealMyResourcesScreen creatorAccountId={mockAccountId}
    onAddResource={jest.fn()} onEditResource={jest.fn()} onBackToHub={back} {...state} />);
  expect(screen.getByRole("header", { name: "My resources" })).toBeTruthy();
  fireEvent.press(screen.getByTestId("my-hub-back-button"));
  expect(back).toHaveBeenCalledTimes(1);
});