import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as ExpoLocation from "expo-location";

import { fetchMyProfile } from "../../../src/services/graphql/profile";
import { useSearchReferenceLocation } from "../../../src/services/location/useSearchReferenceLocation";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn()
}));
jest.mock("../../../src/services/graphql/profile", () => ({ fetchMyProfile: jest.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const profile = (location: object | null) => ({ location }) as Awaited<ReturnType<typeof fetchMyProfile>>;
const fallback = { label: "Tournai", latitude: 50.6072, longitude: 3.3889 };
const home = { label: "Home", latitude: 51, longitude: 4 };
const device = { label: "Current location", latitude: 48, longitude: 2 };

describe("search reference location", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: false } as never);
    jest.mocked(fetchMyProfile).mockResolvedValue(null);
  });

  it("prefers the device over account and Tournai even if the account arrives later", async () => {
    const pending = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    jest.mocked(fetchMyProfile).mockReturnValue(pending.promise);
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockResolvedValue({ coords: { latitude: 48, longitude: 2 } } as never);
    const { result } = renderHook(() => useSearchReferenceLocation("a", "Tournai", "Current location"));
    await waitFor(() => expect(result.current.referenceLocation).toEqual(device));
    await act(async () => { pending.resolve(profile(home)); await pending.promise; });
    expect(result.current.referenceLocation).toEqual(device);
  });

  it("falls back from denied, failed, or invalid device coordinates to the account, then Tournai", async () => {
    jest.mocked(fetchMyProfile).mockResolvedValue(profile(home));
    const first = renderHook(() => useSearchReferenceLocation("a", "Tournai", "Current location"));
    await waitFor(() => expect(first.result.current.referenceLocation).toEqual(home));
    first.unmount();
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockResolvedValue({ coords: { latitude: 91, longitude: 2 } } as never);
    const second = renderHook(() => useSearchReferenceLocation("a", "Tournai", "Current location"));
    await waitFor(() => expect(second.result.current.referenceLocation).toEqual(home));
    second.unmount();
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockRejectedValue(new Error("unavailable"));
    jest.mocked(fetchMyProfile).mockResolvedValue(profile({ ...home, longitude: 181 }));
    const third = renderHook(() => useSearchReferenceLocation("a", "Tournai", "Current location"));
    await act(async () => { await Promise.resolve(); });
    expect(third.result.current.referenceLocation).toEqual(fallback);
  });

  it("never overwrites an explicit selection or an explicit clear with late automatic results; reset restores the best automatic location", async () => {
    const pending = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    const position = deferred<ExpoLocation.LocationObject>();
    jest.mocked(fetchMyProfile).mockReturnValue(pending.promise);
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true } as never);
    jest.mocked(ExpoLocation.getCurrentPositionAsync).mockReturnValue(position.promise);
    const { result, rerender } = renderHook(({ label }: { label: string }) => useSearchReferenceLocation("a", "Tournai", label), { initialProps: { label: "Current location" } });
    act(() => result.current.setReferenceLocation({ label: "Explicit", latitude: 0, longitude: 0 }));
    await act(async () => { pending.resolve(profile(home)); position.resolve({ coords: { latitude: 48, longitude: 2 } } as never); await position.promise; });
    expect(result.current.referenceLocation).toEqual({ label: "Explicit", latitude: 0, longitude: 0 });
    rerender({ label: "Position actuelle" });
    expect(result.current.referenceLocation?.label).toBe("Explicit");
    act(() => result.current.setReferenceLocation(null));
    expect(result.current.referenceLocation).toBeNull();
    act(() => result.current.resetReferenceLocation());
    expect(result.current.referenceLocation).toEqual({ ...device, label: "Position actuelle" });
  });

  it("does not reuse or accept a previous account's location after switching accounts", async () => {
    const old = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    const next = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    jest.mocked(fetchMyProfile).mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const { result, rerender } = renderHook(({ accountId }: { accountId: string }) => useSearchReferenceLocation(accountId, "Tournai", "Current location"), { initialProps: { accountId: "a" } });
    rerender({ accountId: "b" });
    await act(async () => { old.resolve(profile(home)); await old.promise; });
    expect(result.current.referenceLocation).toEqual(fallback);
    await act(async () => { next.resolve(profile({ label: "New", latitude: 0, longitude: 0 })); await next.promise; });
    expect(result.current.referenceLocation).toEqual({ label: "New", latitude: 0, longitude: 0 });
  });
});