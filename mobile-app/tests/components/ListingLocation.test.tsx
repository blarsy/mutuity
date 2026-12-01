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

  await waitFor(() => expect(screen.getByText("Calculated from your current location")).toBeTruthy());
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

it("prefers an already-permitted device location and lets the viewer switch to the saved address", async () => {
  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });

  await waitFor(() => expect(screen.getByText("Calculated from your current location")).toBeTruthy());
  expect(screen.getByText("About 1.1 km away")).toBeTruthy();
  expect(mockLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

  fireEvent.press(screen.getByLabelText("Recalculate distance from saved address"));
  expect(screen.getByText("Calculated from your saved address")).toBeTruthy();
  expect(screen.getByText("About 11.1 km away")).toBeTruthy();
});

it("falls back to the saved address and prompts for permission when device location is requested", async () => {
  mockLocation.getForegroundPermissionsAsync
    .mockResolvedValueOnce({ granted: false } as Awaited<ReturnType<typeof ExpoLocation.getForegroundPermissionsAsync>>)
    .mockResolvedValueOnce({ granted: false } as Awaited<ReturnType<typeof ExpoLocation.getForegroundPermissionsAsync>>);

  const screen = render(<ListingLocation {...listing} currentAccountId="viewer" />, { wrapper });
  await waitFor(() => expect(screen.getByText("Calculated from your saved address")).toBeTruthy());

  mockLocation.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as Awaited<ReturnType<typeof ExpoLocation.requestForegroundPermissionsAsync>>);
  await act(async () => {
    fireEvent.press(screen.getByLabelText("Recalculate distance from current location"));
  });

  expect(mockLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Calculated from your current location")).toBeTruthy();
});
