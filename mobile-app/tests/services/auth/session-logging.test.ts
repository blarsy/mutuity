import * as SecureStore from "expo-secure-store";
import { getPersistedToken, setPersistedToken } from "../../../src/services/auth/session";
import { logUserActionError } from "../../../src/services/monitoring/logger";

jest.mock("expo-secure-store", () => ({
  isAvailableAsync: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}));
jest.mock("../../../src/services/monitoring/logger", () => ({ logUserActionError: jest.fn() }));

describe("secure storage write reporting", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(SecureStore.isAvailableAsync).mockResolvedValue(true);
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null);
  });

  it("reports a failed write while retaining the existing fallback behavior", async () => {
    const error = new Error("private storage details");
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(error);
    await expect(setPersistedToken("private-token")).resolves.toBeUndefined();
    expect(logUserActionError).toHaveBeenCalledWith("secure-storage-write-failed", error);
  });

  it("reports a timed out write once, even if the operation later rejects", async () => {
    jest.useFakeTimers();
    let reject!: (error: Error) => void;
    jest.mocked(SecureStore.setItemAsync).mockReturnValueOnce(new Promise((_, rejectPromise) => { reject = rejectPromise; }));
    const write = setPersistedToken("private-token");
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(1500);
    await expect(write).resolves.toBeUndefined();
    reject(new Error("late rejection"));
    await Promise.resolve();
    expect(logUserActionError).toHaveBeenCalledTimes(1);
    expect(logUserActionError).toHaveBeenCalledWith("secure-storage-write-failed", expect.any(Error));
    jest.useRealTimers();
  });

  it("reports an availability exception for writes but not reads", async () => {
    const error = new Error("availability failed");
    jest.mocked(SecureStore.isAvailableAsync).mockRejectedValue(error);
    await getPersistedToken();
    expect(logUserActionError).not.toHaveBeenCalled();
    await setPersistedToken("private-token");
    expect(logUserActionError).toHaveBeenCalledWith("secure-storage-write-failed", error);
  });
});