import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import * as ExpoLocation from "expo-location";

import { ProximitySelector, type ProximitySelectorProps } from "../../src/components/primitives/ProximitySelector";
import i18n from "../../src/i18n";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  PermissionStatus: { GRANTED: "granted", DENIED: "denied" },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  geocodeAsync: jest.fn(),
  reverseGeocodeAsync: jest.fn()
}));
jest.mock("@react-native-community/slider", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  return { __esModule: true, default: (props: object) => React.createElement(View, props) };
});
jest.mock("react-native-maps", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  return {
    __esModule: true,
    default: (props: object) => React.createElement(View, { ...props, testID: "location-map" }),
    Marker: (props: object) => React.createElement(View, { ...props, testID: "location-marker" }),
    PROVIDER_GOOGLE: "google"
  };
});

function setup(overrides: Partial<ProximitySelectorProps> = {}) {
  const props: ProximitySelectorProps = {
    value: { label: "Tournai center", latitude: 50.6072, longitude: 3.3889 },
    distanceKm: 50,
    maxDistanceKm: 50,
    excludeUnlocated: false,
    excludeUnlocatedLabel: "Exclude unlocated needs",
    onChange: jest.fn(),
    onDistanceChange: jest.fn(),
    onExcludeUnlocatedChange: jest.fn(),
    ...overrides
  };
  const view = render(<PaperProvider><ProximitySelector {...props} /></PaperProvider>);
  return { ...view, props };
}

describe("ProximitySelector", () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    await i18n.changeLanguage("en");
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("shows only the radius/address summary until tapped, then opens the slider, address and interactive map", () => {
    const view = setup();
    expect(view.getByText("50 km around Tournai center")).toBeTruthy();
    expect(view.queryByTestId("location-map")).toBeNull();
    expect(view.queryByTestId("proximity-distance-slider")).toBeNull();
    fireEvent.press(view.getByTestId("proximity-selector"));
    expect(view.getByTestId("proximity-distance-slider")).toHaveProp("maximumValue", 50);
    expect(view.getByDisplayValue("Tournai center")).toBeTruthy();
    expect(view.getByTestId("location-map")).toHaveProp("scrollEnabled", true);
    expect(view.getByTestId("location-marker")).toHaveProp("coordinate", { latitude: 50.6072, longitude: 3.3889 });
  });

  it("confirms the radius, location and exclusion together without changing filters while editing", () => {
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    fireEvent(view.getByTestId("proximity-distance-slider"), "valueChange", 21);
    fireEvent.press(view.getByLabelText("Exclude unlocated needs"));
    expect(view.props.onDistanceChange).not.toHaveBeenCalled();
    expect(view.props.onExcludeUnlocatedChange).not.toHaveBeenCalled();
    fireEvent.press(view.getByText("OK"));
    expect(view.props.onDistanceChange).toHaveBeenCalledWith(21);
    expect(view.props.onExcludeUnlocatedChange).toHaveBeenCalledWith(true);
    expect(view.props.onChange).toHaveBeenCalledWith(view.props.value);
    expect(view.queryByTestId("location-map")).toBeNull();
  });

  it("only requests current location on explicit taps and permits retry after denial", async () => {
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync)
      .mockResolvedValueOnce({ status: "denied", granted: false, canAskAgain: false } as never)
      .mockResolvedValueOnce({ status: "granted", granted: true } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockResolvedValue({ coords: { latitude: 48, longitude: 2 } } as never);
    jest.mocked(ExpoLocation.reverseGeocodeAsync).mockResolvedValue([{ city: "Paris" }] as never);
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    expect(ExpoLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(ExpoLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(view.getByText("Use my current location")));
    expect(view.getByText("Location permission is required to use your current location.")).toBeTruthy();
    expect(ExpoLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(view.getByText("Use my current location")));
    expect(ExpoLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(2);
    expect(view.getByDisplayValue("Paris")).toBeTruthy();
    expect(view.props.onChange).not.toHaveBeenCalled();
    fireEvent.press(view.getByText("OK"));
    expect(view.props.onChange).toHaveBeenCalledWith({ label: "Paris", latitude: 48, longitude: 2 });
  });

  it("resolves a typed address on confirmation without device location permission", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true, json: async () => [{ display_name: "Paris, France", lat: "48.85", lon: "2.35" }]
    } as Response);
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    fireEvent.changeText(view.getByDisplayValue("Tournai center"), "Paris");
    await act(async () => fireEvent.press(view.getByText("OK")));
    expect(view.props.onChange).toHaveBeenCalledWith({ label: "Paris", latitude: 48.85, longitude: 2.35 });
    expect(ExpoLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(ExpoLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(ExpoLocation.geocodeAsync).not.toHaveBeenCalled();
  });

  it("shows a current-location error if device services fail", async () => {
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ status: "granted" } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockRejectedValue(new Error("services disabled"));
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    await act(async () => fireEvent.press(view.getByText("Use my current location")));
    expect(view.getByText("Unable to retrieve your current location right now.")).toBeTruthy();
    expect(view.props.onChange).not.toHaveBeenCalled();
  });

  it("discards edits on cancel and resets the drafts when reopened", () => {
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    fireEvent(view.getByTestId("proximity-distance-slider"), "valueChange", 16);
    fireEvent.press(view.getByLabelText("Exclude unlocated needs"));
    fireEvent.changeText(view.getByDisplayValue("Tournai center"), "Elsewhere");
    fireEvent.press(view.getByText("Cancel"));
    expect(view.props.onChange).not.toHaveBeenCalled();
    expect(view.props.onDistanceChange).not.toHaveBeenCalled();
    expect(view.props.onExcludeUnlocatedChange).not.toHaveBeenCalled();
    fireEvent.press(view.getByTestId("proximity-selector"));
    expect(view.getByTestId("proximity-distance-slider")).toHaveProp("value", 50);
    expect(view.getByDisplayValue("Tournai center")).toBeTruthy();
    fireEvent.press(view.getByText("OK"));
    expect(view.props.onExcludeUnlocatedChange).toHaveBeenCalledWith(false);
  });

  it("reverse geocodes a map tap and confirms the more precise coordinates", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue({
      ok: true, json: async () => ({ display_name: "Precise address" })
    } as Response);
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    const coordinate = { latitude: 50.6078, longitude: 3.3892 };
    await act(async () => {
      fireEvent.press(view.getByTestId("location-map"), { nativeEvent: { coordinate } });
    });
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/reverse?format=jsonv2&lat=50.6078&lon=3.3892"), expect.any(Object));
    expect(view.getByDisplayValue("Precise address")).toBeTruthy();
    expect(view.getByTestId("location-marker")).toHaveProp("coordinate", coordinate);
    expect(view.props.onChange).not.toHaveBeenCalled();
    fireEvent.press(view.getByText("OK"));
    expect(view.props.onChange).toHaveBeenCalledWith({ label: "Precise address", ...coordinate });
  });

  it("falls back to the device reverse geocoder when the network fails", async () => {
    jest.spyOn(global, "fetch").mockRejectedValue(new Error("Offline"));
    jest.mocked(ExpoLocation.reverseGeocodeAsync).mockResolvedValue([{ city: "Tournai", street: "Rue Royale" }] as never);
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    await act(async () => {
      fireEvent.press(view.getByTestId("location-map"), { nativeEvent: { coordinate: { latitude: 50, longitude: 3 } } });
    });
    expect(view.getByDisplayValue("Rue Royale, Tournai")).toBeTruthy();
  });

  it("supports no reference location and clearing an existing address", () => {
    const empty = setup({ value: null });
    expect(empty.getByText("Everywhere · choose a reference address")).toBeTruthy();
    fireEvent.press(empty.getByTestId("proximity-selector"));
    expect(empty.getByTestId("location-map")).toBeTruthy();
    empty.unmount();
    const view = setup();
    fireEvent.press(view.getByTestId("proximity-selector"));
    fireEvent.changeText(view.getByDisplayValue("Tournai center"), "");
    fireEvent.press(view.getByText("OK"));
    expect(view.props.onChange).toHaveBeenCalledWith(null);
  });

  it("does not commit radius/options when a label-only value resolves automatically", async () => {
    jest.mocked(ExpoLocation.geocodeAsync).mockResolvedValue([{ latitude: 50, longitude: 3 }]);
    const view = setup({ value: { label: "Tournai" } });
    await waitFor(() => expect(view.props.onChange).toHaveBeenCalledWith({ label: "Tournai", latitude: 50, longitude: 3 }));
    expect(view.props.onDistanceChange).not.toHaveBeenCalled();
    expect(view.props.onExcludeUnlocatedChange).not.toHaveBeenCalled();
  });

  it("localizes the collapsed summary", async () => {
    await i18n.changeLanguage("fr");
    const view = setup();
    expect(view.getByText("50 km autour de Tournai center")).toBeTruthy();
  });
});