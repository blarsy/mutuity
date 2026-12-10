import { act, fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as ExpoLocation from "expo-location";
import { SearchNeedsScreen } from "../../src/screens/needs/SearchNeedsScreen";
import { fetchSearchNeeds, type NeedItem } from "../../src/services/graphql/needs";
import { NeedIntensity } from "../../src/services/graphql/generated";
import { fetchMyProfile } from "../../src/services/graphql/profile";
import "../../src/i18n";

jest.mock("../../src/services/graphql/needs", () => ({ fetchSearchNeeds: jest.fn() }));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn()
}));
jest.mock("../../src/services/graphql/profile", () => ({ fetchMyProfile: jest.fn() }));
jest.mock("../../src/services/graphql/campaigns", () => ({ fetchLinkableCampaigns: jest.fn().mockResolvedValue([]) }));
jest.mock("../../src/components/primitives/ProximitySelector", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { Pressable, Text } = jest.requireActual<typeof import("react-native")>("react-native");
  return { ProximitySelector: ({ onChange, onDistanceChange, onExcludeUnlocatedChange }: { onChange: (value: unknown) => void; onDistanceChange: (distance: number) => void; onExcludeUnlocatedChange: (value: boolean) => void }) => (
    <>
      <Text>Proximity</Text>
      <Pressable onPress={() => onDistanceChange(21)}><Text>Set radius</Text></Pressable>
      <Pressable onPress={() => onExcludeUnlocatedChange(true)}><Text>Exclude unlocated</Text></Pressable>
      <Pressable onPress={() => onExcludeUnlocatedChange(false)}><Text>Include unlocated</Text></Pressable>
      <Pressable onPress={() => onChange({ label: "Other", latitude: 48, longitude: 2 })}><Text>Choose other</Text></Pressable>
      <Pressable onPress={() => onChange({ label: "Unknown" })}><Text>Choose unresolved</Text></Pressable>
      <Pressable onPress={() => onChange(null)}><Text>Clear location</Text></Pressable>
    </>
  ) };
});

const need = (id: string, extra: Partial<NeedItem> = {}): NeedItem => ({
  id, title: id, description: "", proposedTokenAmount: 10, intensity: NeedIntensity.Sharing,
  distanceKm: 1, located: true, createdAt: null, creatorAccountId: null,
  claimCount: 0, isClaimedByCurrentAccount: false, ...extra
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function screen(accountId: string | null = null) {
  return render(<SafeAreaProvider><PaperProvider><SearchNeedsScreen currentAccountId={accountId}
    campaignOptions={[{ id: "a", title: "A" }, { id: "b", title: "B" }]} /></PaperProvider></SafeAreaProvider>);
}

describe("remote needs search", () => {
  beforeEach(() => {
    jest.mocked(fetchSearchNeeds).mockReset();
    jest.mocked(fetchMyProfile).mockReset().mockResolvedValue(null);
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockReset().mockResolvedValue({ granted: false } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockReset();
  });

  it("debounces campaigns, discards stale results and errors, and clears multi-selection", async () => {
    jest.useFakeTimers();
    try {
      const staleSuccess = deferred<NeedItem[]>();
      const staleFailure = deferred<NeedItem[]>();
      jest.mocked(fetchSearchNeeds).mockReturnValueOnce(staleSuccess.promise)
        .mockReturnValueOnce(staleFailure.promise)
        .mockResolvedValueOnce([need("server-match", { campaignIds: [] })])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([need("cleared")]);
      const view = screen();
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: [] }));
      fireEvent.press(view.getByTestId("needs-campaign-filter-button"));
      fireEvent.press(view.getByText("A"));
      await act(async () => { staleSuccess.resolve([need("stale")]); });
      expect(view.queryByTestId("need-card-stale")).toBeNull();
      await act(async () => { jest.advanceTimersByTime(499); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["a"] }));
      fireEvent.press(view.getByText("B"));
      await act(async () => { staleFailure.reject(new Error("stale")); });
      expect(view.queryByText("We could not load needs.")).toBeNull();
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: ["a", "b"] }));
      expect(view.getByTestId("need-card-server-match")).toBeTruthy();
      fireEvent.press(within(view.getByTestId("needs-campaign-filter-dialog")).getByLabelText("Close"));
      fireEvent.press(view.getByLabelText("Retry"));
      await act(async () => {});
      fireEvent.press(view.getByLabelText("Clear filters"));
      expect(view.getByText("All campaigns")).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ campaignIds: [] }));
      expect(view.getByTestId("need-card-cleared")).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not filter injected needs by campaign", async () => {
    const view = render(<SafeAreaProvider><PaperProvider><SearchNeedsScreen
      needs={[need("unlinked", { campaignIds: [] })]} campaignOptions={[{ id: "a", title: "A" }]} />
    </PaperProvider></SafeAreaProvider>);
    fireEvent.press(view.getByTestId("needs-campaign-filter-button"));
    fireEvent.press(view.getByText("A"));
    expect(view.getByTestId("need-card-unlinked")).toBeTruthy();
    expect(fetchSearchNeeds).not.toHaveBeenCalled();
  });

  it("debounces exclusion, invalidates stale success and failure immediately, and clears it", async () => {
    jest.useFakeTimers();
    try {
      const staleSuccess = deferred<NeedItem[]>();
      const staleFailure = deferred<NeedItem[]>();
      jest.mocked(fetchSearchNeeds).mockReturnValueOnce(staleSuccess.promise)
        .mockReturnValueOnce(staleFailure.promise)
        .mockResolvedValueOnce([need("included")])
        .mockResolvedValueOnce([need("server unlocated", { located: false })])
        .mockResolvedValueOnce([])
        .mockResolvedValue([need("cleared")]);
      const view = screen();
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: false }));
      fireEvent.press(view.getByText("Exclude unlocated"));
      await act(async () => { staleSuccess.resolve([need("stale")]); });
      expect(view.queryByTestId("need-card-stale")).toBeNull();
      await act(async () => { jest.advanceTimersByTime(499); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: true }));
      fireEvent.press(view.getByText("Include unlocated"));
      await act(async () => { staleFailure.reject(new Error("stale")); });
      expect(view.queryByText("We could not load needs.")).toBeNull();
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: false }));
      expect(view.getByTestId("need-card-included")).toBeTruthy();
      fireEvent.press(view.getByText("Exclude unlocated"));
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(view.getByTestId("need-card-server unlocated")).toBeTruthy();
      fireEvent.press(view.getByLabelText("Retry"));
      await act(async () => {});
      fireEvent.press(view.getByLabelText("Clear filters"));
      await act(async () => { jest.advanceTimersByTime(500); });
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ excludeUnlocated: false }));
    } finally { jest.useRealTimers(); }
  });

  it("does not exclude unlocated injected needs", () => {
    const view = render(<SafeAreaProvider><PaperProvider><SearchNeedsScreen
      needs={[need("unlocated", { located: false })]} campaignOptions={[]} /></PaperProvider></SafeAreaProvider>);
    fireEvent.press(view.getByText("Exclude unlocated"));
    expect(view.getByTestId("need-card-unlocated")).toBeTruthy();
    expect(fetchSearchNeeds).not.toHaveBeenCalled();
  });

  it("keeps results visible, rejects stale success/failure, and uses server search semantics", async () => {
    const older = deferred<NeedItem[]>();
    const newer = deferred<NeedItem[]>();
    jest.mocked(fetchSearchNeeds).mockResolvedValueOnce([need("initial")])
      .mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const view = screen();
    await waitFor(() => expect(view.getByTestId("need-card-initial")).toBeTruthy());
    fireEvent.changeText(view.getByPlaceholderText("Search needs"), "first");
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(view.getByTestId("need-card-initial")).toBeTruthy();
    fireEvent.changeText(view.getByPlaceholderText("Search needs"), "creator name");
    await act(async () => { older.reject(new Error("old error")); });
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenCalledTimes(3), { timeout: 2000 });
    expect(view.getByTestId("need-card-initial")).toBeTruthy();
    await act(async () => { newer.resolve([need("different title")]); });
    expect(view.getByTestId("need-card-different title")).toBeTruthy();
    expect(view.queryByText("We could not load needs.")).toBeNull();
  });

  it("waits 500ms after the last text or intensity change before searching", async () => {
    jest.useFakeTimers();
    try {
      jest.mocked(fetchSearchNeeds).mockResolvedValue([need("initial")]);
      const view = screen();
      await act(async () => {});
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);

      fireEvent.changeText(view.getByPlaceholderText("Search needs"), "first");
      await act(async () => { jest.advanceTimersByTime(400); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
      fireEvent.changeText(view.getByPlaceholderText("Search needs"), "final");
      await act(async () => { jest.advanceTimersByTime(499); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(2);
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ searchTerm: "final", intensities: [] }));

      fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
      fireEvent.press(view.getByTestId("need-intensity-checkbox-leg_up"));
      await act(async () => { jest.advanceTimersByTime(499); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(2);
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(fetchSearchNeeds).toHaveBeenCalledTimes(3);
      expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ searchTerm: "final", intensities: [NeedIntensity.LegUp] }));
    } finally {
      jest.useRealTimers();
    }
  });

  it("debounces text filtering for injected needs without issuing network searches", async () => {
    jest.useFakeTimers();
    try {
      const view = render(<SafeAreaProvider><PaperProvider><SearchNeedsScreen
        needs={[need("first"), need("second")]} campaignOptions={[]} /></PaperProvider></SafeAreaProvider>);
      expect(view.getByTestId("need-card-first")).toBeTruthy();
      expect(view.getByTestId("need-card-second")).toBeTruthy();
      fireEvent.changeText(view.getByPlaceholderText("Search needs"), "first");
      await act(async () => { jest.advanceTimersByTime(499); });
      expect(view.getByTestId("need-card-second")).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(view.getByTestId("need-card-first")).toBeTruthy();
      expect(view.queryByTestId("need-card-second")).toBeNull();
      expect(fetchSearchNeeds).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("orders intensity zones and keeps server results visible while selections change", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue([
      need("leg-up", { intensity: NeedIntensity.LegUp }),
      need("sharing", { intensity: NeedIntensity.Sharing }),
      need("commitment", { intensity: NeedIntensity.Commitment }),
      need("rare", { intensity: NeedIntensity.RareContribution })
    ]);
    const view = screen();
    await waitFor(() => expect(view.getByTestId("need-card-rare")).toBeTruthy());
    expect(view.queryByTestId("need-intensity-gradient")).toBeNull();
    expect(view.getByTestId("needs-intensity-filter-summary")).toHaveTextContent("Any");
    expect(view.getByTestId("needs-intensity-filter-button")).toHaveAccessibilityState({ expanded: false });
    fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
    const zoneIds = ["leg_up", "sharing", "commitment", "rare_contribution"];
    const zones = view.getAllByRole("checkbox").filter((element) =>
      element.props.testID?.startsWith("need-intensity-checkbox-")
    );
    expect(zones.map((zone) => zone.props.testID)).toEqual(zoneIds.map((id) => `need-intensity-checkbox-${id}`));
    fireEvent.press(view.getByTestId("need-intensity-checkbox-leg_up"));
    fireEvent.press(view.getByTestId("need-intensity-checkbox-rare_contribution"));
    fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
    expect(view.getByTestId("needs-intensity-filter-summary")).toHaveTextContent("Leg up, Rare contribution");
    expect(view.queryByTestId("need-intensity-gradient")).toBeNull();
    fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
    expect(view.getByTestId("needs-intensity-filter-button")).toHaveAccessibilityState({ expanded: true });
    expect(view.getByTestId("need-card-leg-up")).toBeTruthy();
    expect(view.getByTestId("need-card-rare")).toBeTruthy();
    expect(view.getByTestId("need-card-sharing")).toBeTruthy();
    expect(view.getByTestId("need-card-commitment")).toBeTruthy();
    expect(view.getByTestId("need-intensity-checkbox-leg_up")).toHaveAccessibilityState({ checked: true });
    fireEvent.press(view.getByTestId("need-intensity-checkbox-leg_up"));
    expect(view.getByTestId("need-card-leg-up")).toBeTruthy();
    fireEvent.press(view.getByTestId("need-intensity-checkbox-rare_contribution"));
    expect(view.getByTestId("need-card-leg-up")).toBeTruthy();
    expect(view.getByTestId("need-card-sharing")).toBeTruthy();
    expect(view.getByTestId("need-card-commitment")).toBeTruthy();
    expect(view.getByTestId("need-card-rare")).toBeTruthy();
    expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
    fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
    expect(view.getByTestId("needs-intensity-filter-summary")).toHaveTextContent("Any");
  });

  it("shows server and injected needs without reapplying intensity or distance", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue([need("server", { intensity: NeedIntensity.Sharing, distanceKm: 99 })]);
    const view = screen();
    await waitFor(() => expect(view.getByTestId("need-card-server")).toBeTruthy());
    fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
    fireEvent.press(view.getByTestId("need-intensity-checkbox-leg_up"));
    fireEvent.press(view.getByText("Set radius"));
    expect(view.getByTestId("need-card-server")).toBeTruthy();
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({
      intensities: [NeedIntensity.LegUp], distanceKm: 21
    })), { timeout: 2000 });
    expect(view.getByTestId("need-card-server")).toBeTruthy();
    view.unmount();

    const injected = render(<SafeAreaProvider><PaperProvider><SearchNeedsScreen
      needs={[need("preview", { intensity: NeedIntensity.Sharing, distanceKm: 99 })]} campaignOptions={[]} />
    </PaperProvider></SafeAreaProvider>);
    fireEvent.press(injected.getByTestId("needs-intensity-filter-button"));
    fireEvent.press(injected.getByTestId("need-intensity-checkbox-leg_up"));
    fireEvent.press(injected.getByText("Set radius"));
    expect(injected.getByTestId("need-card-preview")).toBeTruthy();
  });

  it("debounces intensity changes, ignores stale responses and requeries when cleared", async () => {
    const stale = deferred<NeedItem[]>();
    jest.mocked(fetchSearchNeeds)
      .mockResolvedValueOnce([need("initial", { intensity: NeedIntensity.Sharing })])
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce([need("leg-up", { intensity: NeedIntensity.LegUp }), need("rare", { intensity: NeedIntensity.RareContribution })])
      .mockResolvedValueOnce([need("all", { intensity: NeedIntensity.Sharing })]);
    const view = screen();
    await waitFor(() => expect(view.getByTestId("need-card-initial")).toBeTruthy());
    expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ intensities: [] }));
    fireEvent.press(view.getByTestId("needs-intensity-filter-button"));
    fireEvent.press(view.getByTestId("need-intensity-checkbox-leg_up"));
    expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ intensities: [NeedIntensity.LegUp] })), { timeout: 2000 });
    fireEvent.press(view.getByTestId("need-intensity-checkbox-rare_contribution"));
    await act(async () => { stale.resolve([need("stale", { intensity: NeedIntensity.LegUp })]); });
    expect(view.queryByTestId("need-card-stale")).toBeNull();
    await waitFor(() => expect(view.getByTestId("need-card-rare")).toBeTruthy(), { timeout: 2000 });
    expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ intensities: [NeedIntensity.LegUp, NeedIntensity.RareContribution] }));
    fireEvent.press(view.getByTestId("need-intensity-checkbox-leg_up"));
    fireEvent.press(view.getByTestId("need-intensity-checkbox-rare_contribution"));
    await waitFor(() => expect(view.getByTestId("need-card-all")).toBeTruthy(), { timeout: 2000 });
    expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ intensities: [] }));
    expect(fetchSearchNeeds).toHaveBeenCalledTimes(4);
  });

  it("hides prior-account results immediately when accounts change", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValueOnce([need("private claim state")])
      .mockReturnValueOnce(deferred<NeedItem[]>().promise);
    const view = screen("first");
    await waitFor(() => expect(view.getByTestId("need-card-private claim state")).toBeTruthy());
    view.rerender(<SafeAreaProvider><PaperProvider><SearchNeedsScreen currentAccountId="second"
      campaignOptions={[]} /></PaperProvider></SafeAreaProvider>);
    expect(view.queryByTestId("need-card-private claim state")).toBeNull();
  });

  it("debounces selected and cleared coordinates and ignores stale successes", async () => {
    const stale = deferred<NeedItem[]>();
    jest.mocked(fetchSearchNeeds).mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce([need("other")]).mockResolvedValueOnce([need("fallback")]);
    const view = screen();
    fireEvent.press(view.getByText("Proximity"));
    fireEvent.press(view.getByText("Choose other"));
    await act(async () => { stale.resolve([need("stale")]); });
    expect(view.queryByTestId("need-card-stale")).toBeNull();
    await waitFor(() => expect(view.getByTestId("need-card-other")).toBeTruthy(), { timeout: 2000 });
    expect(jest.mocked(fetchSearchNeeds).mock.calls[1]![0]).toMatchObject({
      referenceLocation: { latitude: 48, longitude: 2 }, distanceKm: 50
    });
    fireEvent.press(view.getByText("Clear location"));
    await waitFor(() => expect(view.getByTestId("need-card-fallback")).toBeTruthy(), { timeout: 2000 });
    expect(jest.mocked(fetchSearchNeeds).mock.calls[2]![0]).toMatchObject({ referenceLocation: null, distanceKm: null });
  });

  it("warns when the server's bounded result set may be incomplete", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue(Array.from({ length: 50 }, (_, index) => need(`need-${index}`)));
    const view = screen();
    await waitFor(() => expect(view.getByText(/Showing up to 50 results/)).toBeTruthy());
  });

  it("debounces a confirmed radius from the shared selector into the server filters", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue([need("initial")]);
    const view = screen();
    await waitFor(() => expect(view.getByTestId("need-card-initial")).toBeTruthy());
    fireEvent.press(view.getByText("Set radius"));
    expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ distanceKm: 21 })), { timeout: 2000 });
  });

  it("does not search a different location when an address cannot be resolved", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue([need("initial")]);
    const view = screen();
    await waitFor(() => expect(view.getByTestId("need-card-initial")).toBeTruthy());
    fireEvent.press(view.getByText("Proximity"));
    fireEvent.press(view.getByText("Choose unresolved"));
    expect(view.getByText("Unable to retrieve location details right now.")).toBeTruthy();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 600)); });
    expect(fetchSearchNeeds).toHaveBeenCalledTimes(1);
    expect(view.getByTestId("need-card-initial")).toBeTruthy();
  });

  it("uses the account by default and restores it after clearing an explicit location", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue([]);
    jest.mocked(fetchMyProfile).mockResolvedValue({ location: { label: "Home", latitude: 51, longitude: 4 } } as never);
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockResolvedValue({ coords: { latitude: 49, longitude: 3 } } as never);
    const view = screen("a");
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 51, longitude: 4 }, distanceKm: 50 })), { timeout: 2000 });
    expect(ExpoLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(ExpoLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
    fireEvent.press(view.getByText("Proximity"));
    fireEvent.press(view.getByText("Choose other"));
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 48, longitude: 2 }, distanceKm: 50 })), { timeout: 2000 });
    fireEvent.press(view.getByLabelText("Clear filters"));
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 51, longitude: 4 }, distanceKm: 50 })), { timeout: 2000 });
  });

  it("uses the account location if device location is unavailable", async () => {
    jest.mocked(fetchSearchNeeds).mockResolvedValue([]);
    jest.mocked(fetchMyProfile).mockResolvedValue({ location: { label: "Home", latitude: 51, longitude: 4 } } as never);
    screen("a");
    await waitFor(() => expect(fetchSearchNeeds).toHaveBeenLastCalledWith(expect.objectContaining({ referenceLocation: { latitude: 51, longitude: 4 }, distanceKm: 50 })), { timeout: 2000 });
  });
});