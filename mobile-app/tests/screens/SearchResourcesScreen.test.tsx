import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import * as ExpoLocation from "expo-location";

import { SearchResourcesScreen, type SearchResourceItem } from "../../src/screens/resources/SearchResourcesScreen";
import { fetchSearchResources } from "../../src/services/graphql/resources";
import { fetchMyProfile } from "../../src/services/graphql/profile";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn()
}));
jest.mock("../../src/services/graphql/profile", () => ({ fetchMyProfile: jest.fn() }));

jest.mock("react-i18next", () => {
  const t = (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key;
  return { useTranslation: () => ({ t }) };
});

jest.mock("../../src/services/graphql/resources", () => ({
  fetchSearchResources: jest.fn(),
  fetchResourceCategories: jest.fn()
}));
jest.mock("../../src/services/graphql/campaigns", () => ({ fetchLinkableCampaigns: jest.fn() }));
jest.mock("../../src/components/campaignExplainer/CampaignExplainerButton", () => ({ CampaignExplainerButton: () => null }));
jest.mock("../../src/components/listings/SearchListingCards", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Text } = jest.requireActual<typeof import("react-native")>("react-native");
  return { ResourceSearchCard: ({ listing }: { listing: SearchResourceItem }) => React.createElement(Text, null, listing.title) };
});
jest.mock("../../src/components/primitives", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text, View, TextInput } = jest.requireActual<typeof import("react-native")>("react-native");
  return {
    ScreenContainer: ({ children }: { children: React.ReactNode }) => React.createElement(View, null, children),
    AppSegmentedButtons: () => null,
    FormTextInput: (props: object) => React.createElement(TextInput, props),
    PickerDialog: ({ visible, title, onChange }: { visible: boolean; title: string; onChange: (values: string[]) => void }) =>
      visible ? React.createElement(View, null,
        React.createElement(Pressable, { onPress: () => onChange(title === "Categories" ? ["3"] : ["campaign-1", "campaign-2"]) }, React.createElement(Text, null, `Select ${title}`)),
        title === "Campaigns" ? React.createElement(Pressable, { onPress: () => onChange(["campaign-1"]) }, React.createElement(Text, null, "Select one campaign")) : null,
        title === "Categories" ? React.createElement(Pressable, { onPress: () => onChange(["3", "4"]) }, React.createElement(Text, null, "Select multiple categories")) : null,
        title === "Categories" ? React.createElement(Pressable, { onPress: () => onChange([]) }, React.createElement(Text, null, "Clear categories")) : null) : null,
    ProximitySelector: ({ onChange, onDistanceChange, onExcludeUnlocatedChange, excludeUnlocatedLabel }: {
      onChange: (value: object | null) => void;
      onDistanceChange: (distance: number) => void;
      onExcludeUnlocatedChange: (exclude: boolean) => void;
      excludeUnlocatedLabel: string;
    }) =>
      React.createElement(View, null,
        React.createElement(Text, null, "Proximity"),
        React.createElement(Pressable, { onPress: () => onDistanceChange(21) }, React.createElement(Text, null, "Set radius")),
        React.createElement(Pressable, { onPress: () => onExcludeUnlocatedChange(true) }, React.createElement(Text, null, excludeUnlocatedLabel)),
        React.createElement(Pressable, { onPress: () => onExcludeUnlocatedChange(false) }, React.createElement(Text, null, "Include unlocated")),
        React.createElement(Pressable, { onPress: () => onChange({ label: "Paris", latitude: 48.85, longitude: 2.35 }) }, React.createElement(Text, null, "Set Paris")),
        React.createElement(Pressable, { onPress: () => onChange({ label: "Unknown" }) }, React.createElement(Text, null, "Set unknown")),
        React.createElement(Pressable, { onPress: () => onChange(null) }, React.createElement(Text, null, "Clear location")))
  };
});

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

const item = (id: string, overrides: Partial<SearchResourceItem> = {}): SearchResourceItem => ({
  id, title: id, description: "", createdAt: null, creatorAccountId: null, creatorDisplayName: null,
  category: "Food", distanceKm: 2, type: "product", canBeTakenAway: false, canBeDelivered: false,
  canBeExchanged: false, canBeGifted: false, located: true, campaignIds: ["campaign-1"], imageUrls: [],
  ...overrides
});
const mockFetch = jest.mocked(fetchSearchResources);
const renderScreen = () => render(<PaperProvider><SearchResourcesScreen campaignOptions={[]} categoryOptions={[{ code: 3, label: "Food", labelFr: "Alimentation" }, { code: 4, label: "Garden", labelFr: "Jardin" }]} /></PaperProvider>);
const flush = async () => { await act(async () => { await Promise.resolve(); }); };
const debounce = async () => { await act(async () => { jest.advanceTimersByTime(500); }); };

describe("SearchResourcesScreen remote search", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockFetch.mockReset();
    jest.mocked(fetchMyProfile).mockReset().mockResolvedValue(null);
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockReset().mockResolvedValue({ granted: false } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockReset();
  });
  afterEach(() => { jest.useRealTimers(); });

  it("sends categories and exclusion to the server", async () => {
    mockFetch.mockResolvedValueOnce([
      item("Food result"),
      item("Other result", { category: "Other" }),
      item("No campaign", { campaignIds: [] }),
      item("Unlocated", { located: false })
    ]).mockResolvedValueOnce([
      item("Food result"),
      item("Second campaign", { category: "Other", campaignIds: ["campaign-2"] }),
      item("No campaign", { campaignIds: [] }),
      item("Unlocated", { located: false })
    ]).mockResolvedValueOnce([item("Food result")]);
    const screen = renderScreen();
    await flush();
    expect(screen.getByText("Other result")).toBeTruthy();
    fireEvent.press(screen.getByText("Categories"));
    fireEvent.press(screen.getByText("Select Categories"));
    expect(screen.getByText("Other result")).toBeTruthy();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ categoryCodes: [3] }));
    expect(screen.queryByText("Other result")).toBeNull();
    expect(screen.getByText("No campaign")).toBeTruthy();
    expect(screen.getByText("Unlocated")).toBeTruthy();
    fireEvent.press(screen.getByText("Proximity"));
    fireEvent.press(screen.getByText("Exclude unlocated resources"));
    expect(screen.getByText("Unlocated")).toBeTruthy();
    await debounce();
    expect(screen.getByText("Food result")).toBeTruthy();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: true }));
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it("debounces exclusion, invalidates stale success and failure, and clears it", async () => {
    const staleSuccess = deferred<SearchResourceItem[]>();
    const staleFailure = deferred<SearchResourceItem[]>();
    mockFetch.mockReturnValueOnce(staleSuccess.promise).mockReturnValueOnce(staleFailure.promise)
      .mockResolvedValueOnce([item("server unlocated", { located: false })])
      .mockResolvedValueOnce([])
      .mockResolvedValue([item("cleared")]);
    const screen = renderScreen();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: false }));
    fireEvent.press(screen.getByText("Exclude unlocated resources"));
    await act(async () => { staleSuccess.resolve([item("stale")]); });
    expect(screen.queryByText("stale")).toBeNull();
    await act(async () => { jest.advanceTimersByTime(499); });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(1); });
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: true }));
    fireEvent.press(screen.getByText("Include unlocated"));
    await act(async () => { staleFailure.reject(new Error("stale")); });
    expect(screen.queryByText("We could not load resources.")).toBeNull();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: false }));
    expect(screen.getByText("server unlocated")).toBeTruthy();
    fireEvent.press(screen.getByText("Exclude unlocated resources"));
    await debounce();
    fireEvent.press(screen.getByLabelText("Clear filters"));
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: false }));
  });

  it("treats server option matches as authoritative, including for injected data", async () => {
    mockFetch.mockResolvedValue([item("server result", { type: "product", located: false })]);
    const screen = renderScreen();
    await flush();
    fireEvent.press(screen.getByText("Options"));
    fireEvent.press(screen.getByLabelText("Service"));
    fireEvent.press(screen.getByLabelText("Delivery"));
    fireEvent.press(screen.getByLabelText("Gift"));
    fireEvent.press(screen.getByText("Exclude unlocated resources"));
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({
      excludeUnlocated: true, natureOptions: { isProduct: false, isService: true },
      transportOptions: { canBeTakenAway: false, canBeDelivered: true },
      exchangeOptions: { canBeExchanged: false, canBeGifted: true }
    }));
    expect(screen.getByText("server result")).toBeTruthy();
    screen.unmount();
    mockFetch.mockClear();
    const injected = render(<PaperProvider><SearchResourcesScreen
      resources={[item("injected", { type: "product", located: false })]} campaignOptions={[]} categoryOptions={[]} />
    </PaperProvider>);
    fireEvent.press(injected.getByText("Options"));
    fireEvent.press(injected.getByLabelText("Service"));
    fireEvent.press(injected.getByLabelText("Delivery"));
    fireEvent.press(injected.getByLabelText("Gift"));
    fireEvent.press(injected.getByText("Exclude unlocated resources"));
    await debounce();
    expect(injected.getByText("injected")).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("debounces campaigns, discards stale results and errors, and clears multi-selection", async () => {
    const staleSuccess = deferred<SearchResourceItem[]>();
    const staleFailure = deferred<SearchResourceItem[]>();
    mockFetch.mockReturnValueOnce(staleSuccess.promise).mockReturnValueOnce(staleFailure.promise)
      .mockResolvedValueOnce([item("server match", { campaignIds: [] })])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([item("cleared")]);
    const screen = renderScreen();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: [] }));
    fireEvent.press(screen.getByText("Campaigns"));
    fireEvent.press(screen.getByText("Select one campaign"));
    await act(async () => { staleSuccess.resolve([item("stale")]); });
    expect(screen.queryByText("stale")).toBeNull();
    await act(async () => { jest.advanceTimersByTime(499); });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(1); });
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["campaign-1"] }));
    fireEvent.press(screen.getByText("Select Campaigns"));
    await act(async () => { staleFailure.reject(new Error("stale")); });
    expect(screen.queryByText("We could not load resources.")).toBeNull();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["campaign-1", "campaign-2"] }));
    expect(screen.getByText("server match")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Retry"));
    await flush();
    fireEvent.press(screen.getByLabelText("Clear filters"));
    expect(screen.getByText("All campaigns")).toBeTruthy();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: [] }));
    expect(screen.getByText("cleared")).toBeTruthy();
  });

  it("does not filter injected resources by campaign", async () => {
    const screen = render(<PaperProvider><SearchResourcesScreen
      resources={[item("unlinked", { campaignIds: [] })]} campaignOptions={[]} categoryOptions={[]} />
    </PaperProvider>);
    fireEvent.press(screen.getByText("Campaigns"));
    fireEvent.press(screen.getByText("Select Campaigns"));
    await debounce();
    expect(screen.getByText("unlinked")).toBeTruthy();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("keeps results on refresh, ignores stale responses during debounce and out of order, and recovers from refresh errors", async () => {
    const first = deferred<SearchResourceItem[]>();
    const second = deferred<SearchResourceItem[]>();
    const third = deferred<SearchResourceItem[]>();
    mockFetch.mockResolvedValueOnce([item("original")]).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
    const screen = renderScreen();
    await flush();
    fireEvent.press(screen.getByLabelText("Retry"));
    expect(screen.getByText("original")).toBeTruthy();
    expect(screen.getByText("Loading...")).toBeTruthy();
    fireEvent.changeText(screen.getByPlaceholderText("Search resources"), "new");
    await act(async () => { first.resolve([item("obsolete")]); await first.promise; });
    expect(screen.getByText("original")).toBeTruthy();
    expect(screen.queryByText("obsolete")).toBeNull();
    await debounce();
    fireEvent.press(screen.getByLabelText("Retry"));
    await act(async () => { third.resolve([item("newest")]); await third.promise; });
    await act(async () => { second.resolve([item("new old")]); await second.promise; });
    expect(screen.getByText("newest")).toBeTruthy();
    expect(screen.queryByText("new old")).toBeNull();
    mockFetch.mockRejectedValueOnce(new Error("offline"));
    fireEvent.press(screen.getByLabelText("Retry"));
    await flush();
    expect(screen.getByText("newest")).toBeTruthy();
    expect(screen.getByText("We could not load resources.")).toBeTruthy();
  });

  it("invalidates an in-flight response when categories change", async () => {
    const pending = deferred<SearchResourceItem[]>();
    mockFetch.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([item("Matched second category", { category: "Other" })]);
    const screen = renderScreen();
    fireEvent.press(screen.getByText("Categories"));
    fireEvent.press(screen.getByText("Select Categories"));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve([item("Stale")]); await pending.promise; });
    expect(screen.queryByText("Stale")).toBeNull();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ categoryCodes: [3] }));
    expect(screen.getByText("Matched second category")).toBeTruthy();
  });

  it("debounces a confirmed radius from the shared selector into the server filters", async () => {
    mockFetch.mockResolvedValue([item("original")]);
    const screen = renderScreen();
    await flush();
    fireEvent.press(screen.getByText("Set radius"));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("original")).toBeTruthy();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ distanceKm: 21 }));
  });

  it("does not reapply distance to server or injected results", async () => {
    mockFetch.mockResolvedValue([item("server distance", { distanceKm: 99 })]);
    const screen = renderScreen();
    await flush();
    expect(screen.getByText("server distance")).toBeTruthy();
    fireEvent.press(screen.getByText("Set radius"));
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ distanceKm: 21 }));
    expect(screen.getByText("server distance")).toBeTruthy();
    screen.unmount();

    const injected = render(<PaperProvider><SearchResourcesScreen
      resources={[item("preview distance", { distanceKm: 99 })]} campaignOptions={[]} categoryOptions={[]} />
    </PaperProvider>);
    fireEvent.press(injected.getByText("Set radius"));
    await debounce();
    expect(injected.getByText("preview distance")).toBeTruthy();
  });

  it("debounces multiple category codes and clearing them back to an unfiltered request", async () => {
    mockFetch.mockResolvedValue([]);
    const screen = renderScreen();
    await flush();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ categoryCodes: [] }));
    fireEvent.press(screen.getByText("Categories"));
    fireEvent.press(screen.getByText("Select Categories"));
    fireEvent.press(screen.getByText("Select multiple categories"));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ categoryCodes: [3, 4] }));
    fireEvent.press(screen.getByText("Clear categories"));
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ categoryCodes: [] }));
  });

  it("debounces server-side text and option changes into one request", async () => {
    mockFetch.mockResolvedValue([]);
    const screen = renderScreen();
    await flush();
    fireEvent.changeText(screen.getByPlaceholderText("Search resources"), "bike");
    fireEvent.press(screen.getByText("Options"));
    fireEvent.press(screen.getByLabelText("Service"));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await debounce();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1]?.[0]).toMatchObject({ searchTerm: "bike", natureOptions: { isService: true } });
  });

  it("retains server matches on creator or category text", async () => {
    mockFetch.mockResolvedValueOnce([]).mockResolvedValueOnce([item("A different title")]);
    const screen = renderScreen();
    await flush();
    fireEvent.changeText(screen.getByPlaceholderText("Search resources"), "creator name");
    await debounce();
    await flush();
    expect(screen.getByText("A different title")).toBeTruthy();
  });

  it("passes default and selected coordinates and waits for unresolved locations", async () => {
    mockFetch.mockResolvedValue([]);
    const screen = renderScreen();
    await flush();
    expect(mockFetch.mock.calls[0]?.[0]).toMatchObject({ hasReferenceLocation: true, referenceLocation: { latitude: 50.6072, longitude: 3.3889 }, distanceKm: 50 });
    fireEvent.press(screen.getByText("Proximity"));
    fireEvent.press(screen.getByText("Set Paris"));
    await debounce();
    expect(mockFetch.mock.calls[1]?.[0]).toMatchObject({ hasReferenceLocation: true, referenceLocation: { latitude: 48.85, longitude: 2.35 } });
    fireEvent.press(screen.getByText("Set unknown"));
    expect(screen.getByText("Choose a location with coordinates to filter by distance.")).toBeTruthy();
    await debounce();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    fireEvent.press(screen.getByText("Clear location"));
    await debounce();
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockFetch.mock.calls[2]?.[0]).toMatchObject({ hasReferenceLocation: false, referenceLocation: null });
  });

  it("searches from the account by default and returns to it when filters are cleared", async () => {
    mockFetch.mockResolvedValue([]);
    jest.mocked(fetchMyProfile).mockResolvedValue({ location: { label: "Home", latitude: 51, longitude: 4 } } as never);
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockResolvedValue({ coords: { latitude: 48, longitude: 2 } } as never);
    const screen = render(<PaperProvider><SearchResourcesScreen currentAccountId="a" campaignOptions={[]} categoryOptions={[]} /></PaperProvider>);
    await flush();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 51, longitude: 4 }, distanceKm: 50 }));
    expect(ExpoLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(ExpoLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText("Proximity"));
    fireEvent.press(screen.getByText("Set Paris"));
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 48.85, longitude: 2.35 } }));
    fireEvent.press(screen.getByLabelText("Clear filters"));
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 51, longitude: 4 }, distanceKm: 50 }));
  });

  it("uses the account location when device permission is denied", async () => {
    mockFetch.mockResolvedValue([]);
    jest.mocked(fetchMyProfile).mockResolvedValue({ location: { label: "Home", latitude: 51, longitude: 4 } } as never);
    render(<PaperProvider><SearchResourcesScreen currentAccountId="a" campaignOptions={[]} categoryOptions={[]} /></PaperProvider>);
    await flush();
    await debounce();
    expect(mockFetch).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 51, longitude: 4 }, distanceKm: 50 }));
  });
});
