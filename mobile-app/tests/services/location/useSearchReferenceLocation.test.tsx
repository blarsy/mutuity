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

describe("search reference location", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(ExpoLocation.requestForegroundPermissionsAsync).mockResolvedValue({ granted: true } as never);
    jest.mocked(fetchMyProfile).mockResolvedValue(null);
  });

  it("uses the saved address without requesting permission or accessing the device on mount or remount", async () => {
    jest.mocked(fetchMyProfile).mockResolvedValue(profile(home));
    const first = renderHook(() => useSearchReferenceLocation("a", "Tournai"));
    await waitFor(() => expect(first.result.current.referenceLocation).toEqual(home));
    first.unmount();
    const second = renderHook(() => useSearchReferenceLocation("a", "Tournai"));
    await waitFor(() => expect(second.result.current.referenceLocation).toEqual(home));
    expect(ExpoLocation.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(ExpoLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it("falls back to Tournai when the profile is missing, invalid or unavailable", async () => {
    jest.mocked(fetchMyProfile).mockResolvedValueOnce(null)
      .mockResolvedValueOnce(profile({ ...home, longitude: 181 }))
      .mockRejectedValueOnce(new Error("unavailable"));
    for (let i = 0; i < 3; i += 1) {
      const hook = renderHook(() => useSearchReferenceLocation("a", "Tournai"));
      await act(async () => { await Promise.resolve(); });
      expect(hook.result.current.referenceLocation).toEqual(fallback);
      hook.unmount();
    }
  });

  it("never overwrites an explicit selection or clear with a late profile; reset restores the saved address", async () => {
    const pending = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    jest.mocked(fetchMyProfile).mockReturnValue(pending.promise);
    const { result } = renderHook(() => useSearchReferenceLocation("a", "Tournai"));
    act(() => result.current.setReferenceLocation({ label: "Explicit", latitude: 0, longitude: 0 }));
    await act(async () => { pending.resolve(profile(home)); await pending.promise; });
    expect(result.current.referenceLocation).toEqual({ label: "Explicit", latitude: 0, longitude: 0 });
    act(() => result.current.setReferenceLocation(null));
    expect(result.current.referenceLocation).toBeNull();
    act(() => result.current.resetReferenceLocation());
    expect(result.current.referenceLocation).toEqual(home);
  });

  it("does not reuse or accept a previous account's location after switching accounts", async () => {
    const old = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    const next = deferred<Awaited<ReturnType<typeof fetchMyProfile>>>();
    jest.mocked(fetchMyProfile).mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const { result, rerender } = renderHook(({ accountId }: { accountId: string }) => useSearchReferenceLocation(accountId, "Tournai"), { initialProps: { accountId: "a" } });
    rerender({ accountId: "b" });
    await act(async () => { old.resolve(profile(home)); await old.promise; });
    expect(result.current.referenceLocation).toEqual(fallback);
    await act(async () => { next.resolve(profile({ label: "New", latitude: 0, longitude: 0 })); await next.promise; });
    expect(result.current.referenceLocation).toEqual({ label: "New", latitude: 0, longitude: 0 });
  });
});