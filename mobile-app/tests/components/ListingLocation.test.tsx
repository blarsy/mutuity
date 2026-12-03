import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Linking, Platform } from "react-native";
import { PaperProvider } from "react-native-paper";

import { ListingLocation } from "../../src/components/ListingLocation";
import * as ExpoLocation from "expo-location";
import { fetchMyProfile } from "../../src/services/graphql/profile";

import "../../src/i18n";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn()
}));
jest.mock("../../src/services/graphql/profile", () => ({ fetchMyProfile: jest.fn() }));

const mockLocation = ExpoLocation as jest.Mocked<typeof ExpoLocation>;
const mockFetchMyProfile = fetchMyProfile as jest.MockedFunction<typeof fetchMyProfile>;
const wrapper = ({ children }: { children: React.ReactNode }) => <PaperProvider>{children}</PaperProvider>;
const listing = { address: "12 rue du Test, Tournai", latitude: 50.6072, longitude: 3.3889 };

beforeEach(() => {
  jest.clearAllMocks();
  mockFetchMyProfile.mockResolvedValue({
    accountId: "viewer",
    displayName: "Viewer",
    email: "",
    avatarUrl: null,
    location: { label: "Saved address", latitude: 50.7072, longitude: 3.3889 },
    bio: ""
  });
  mockLocation.getForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof ExpoLocation.getForegroundPermissionsAsync>>);
  mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof ExpoLocation.requestForegroundPermissionsAsync>>);
  mockLocation.getCurrentPositionAsync.mockResolvedValue({
    coords: { latitude: 50.6172, longitude: 3.3889 }
  } as Awaited<ReturnType<typeof ExpoLocation.getCurrentPositionAsync>>);
});

afterEach(() => {
  jest.restoreAllMocks();
});

it("expands the address to navigation and displays a static minimap", async () => {
  const openUrl = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });

  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());
  expect(screen.getByText(listing.address)).toBeTruthy();
  expect(screen.getByTestId("listing-location-map")).toBeTruthy();
  expect(screen.queryByText("Open in navigation app")).toBeNull();

  fireEvent.press(screen.getByLabelText("Address and navigation options"));
  fireEvent.press(screen.getByText("Open in navigation app"));

  const destination = encodeURIComponent(listing.address);
  expect(openUrl).toHaveBeenCalledWith(
    Platform.OS === "ios" ? `http://maps.apple.com/?daddr=${destination}` : `geo:0,0?q=${destination}`
  );
});

it("uses the saved address without reading the device even if permission was granted", async () => {
  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });

  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());
  expect(screen.getByText("About 11.1 km away")).toBeTruthy();
  expect(mockLocation.getForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(mockLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();

  await act(async () => fireEvent.press(screen.getByLabelText("Recalculate distance from current location")));
  expect(screen.getByText("Calculated from your current location")).toBeTruthy();
  expect(screen.getByText("About 1.1 km away")).toBeTruthy();
  expect(mockLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

  fireEvent.press(screen.getByLabelText("Recalculate distance from saved address"));
  expect(screen.getByText("Calculated from your saved address")).toBeTruthy();
  expect(screen.getByText("About 11.1 km away")).toBeTruthy();
});

it("falls back to the saved address and prompts for permission when device location is requested", async () => {
  mockLocation.getForegroundPermissionsAsync
    .mockResolvedValue({ granted: false } as Awaited<ReturnType<typeof ExpoLocation.getForegroundPermissionsAsync>>);

  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });
  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());

  mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof ExpoLocation.requestForegroundPermissionsAsync>>);
  await act(async () => {
    fireEvent.press(screen.getByLabelText("Recalculate distance from current location"));
  });

  expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Calculated from your current location")).toBeTruthy();
});

it("preserves the saved distance and allows explicit retries after denial", async () => {
  mockLocation.getForegroundPermissionsAsync.mockResolvedValue({ granted: false } as never);
  mockLocation.requestForegroundPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false } as never)
    .mockResolvedValueOnce({ granted: true } as never);
  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });
  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());
  await act(async () => fireEvent.press(screen.getByLabelText("Recalculate distance from current location")));
  expect(screen.getByText("Location permission is required to use your current location.")).toBeTruthy();
  expect(screen.getByText("Calculated from your saved address")).toBeTruthy();
  expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  await act(async () => fireEvent.press(screen.getByLabelText("Recalculate distance from current location")));
  expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Location permission is required to use your current location.")).toBeNull();
  expect(screen.getByText("Calculated from your current location")).toBeTruthy();
});

it("shows an unavailable message when the explicit lookup fails and supports no saved address", async () => {
  mockLocation.getCurrentPositionAsync.mockRejectedValue(new Error("services disabled"));
  const screen = render(<ListingLocation {...listing} />, { wrapper });
  expect(screen.getByText("Distance unavailable")).toBeTruthy();
  expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  await act(async () => fireEvent.press(screen.getByLabelText("Recalculate distance from current location")));
  expect(screen.getByText("Unable to retrieve your current location right now.")).toBeTruthy();
  expect(screen.getByText("Distance unavailable")).toBeTruthy();
});

it("ignores a late device position after changing accounts", async () => {
  let resolvePosition!: (value: Awaited<ReturnType<typeof ExpoLocation.getCurrentPositionAsync>>) => void;
  mockLocation.getCurrentPositionAsync.mockReturnValue(new Promise((resolve) => { resolvePosition = resolve; }));
  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });
  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());
  await act(async () => { fireEvent.press(screen.getByLabelText("Recalculate distance from current location")); });
  screen.rerender(<ListingLocation {...listing} currentAccountId="other" />);
  await act(async () => { resolvePosition({ coords: { latitude: 50.6172, longitude: 3.3889 } } as never); });
  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());
  expect(screen.queryByText("Calculated from your current location")).toBeNull();
});

it("keeps the saved address if the user selects it while a device lookup is pending", async () => {
  let resolvePosition!: (value: Awaited<ReturnType<typeof ExpoLocation.getCurrentPositionAsync>>) => void;
  mockLocation.getCurrentPositionAsync.mockReturnValue(new Promise((resolve) => { resolvePosition = resolve; }));
  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });
  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());
  await act(async () => { fireEvent.press(screen.getByLabelText("Recalculate distance from current location")); });
  fireEvent.press(screen.getByLabelText("Recalculate distance from saved address"));
  await act(async () => { resolvePosition({ coords: { latitude: 50.6172, longitude: 3.3889 } } as never); });
  expect(screen.getByText("Calculated from your saved address")).toBeTruthy();
  expect(screen.queryByText("Calculated from your current location")).toBeNull();
});
