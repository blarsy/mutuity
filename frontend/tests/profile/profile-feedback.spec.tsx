/** @jest-environment jsdom */
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useMutation, useQuery } from "@apollo/client/react";

import ProfilePage from "../../src/pages/profile";
import {
  ACCOUNT_PROFILE_QUERY,
  DELETE_MY_ACCOUNT_MUTATION,
  REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION,
  UPDATE_ACCOUNT_PROFILE_MUTATION
} from "../../src/features/profile/profile.queries";

jest.mock("@apollo/client/react", () => ({ useQuery: jest.fn(), useMutation: jest.fn() }));
jest.mock("next/router", () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "fr" } })
}));
jest.mock("../../src/features/auth/AuthProvider", () => ({
  useAuth: () => ({ session: { account: { id: "account-id" } }, refreshSession: jest.fn(), signOut: jest.fn() })
}));
jest.mock("../../src/features/auth/requireAuth", () => ({ useRequireAuth: () => ({ isAuthenticated: true }) }));
jest.mock("../../src/features/auth/ChangePasswordDialog", () => ({
  ChangePasswordDialog: ({ open, onClose, onSuccess }: { open: boolean; onClose: () => void; onSuccess: () => void }) =>
    open ? <button onClick={() => { onClose(); onSuccess(); }}>complete password change</button> : null
}));
jest.mock("../../src/components/SingleImageUploadField", () => ({ SingleImageUploadField: () => null }));
jest.mock("../../src/components/PageContainer", () => ({ PageContainer: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock("../../src/components/LocationPicker", () => ({ LocationPicker: () => null }));

const profile = { accountById: { id: "account-id", preferredLanguage: "fr" } };
const currentEmail = { currentAccountEmail: "me@example.com" };
const updateProfile = jest.fn();
const requestEmail = jest.fn();
const deleteAccount = jest.fn();
const refetch = jest.fn().mockResolvedValue({});

function button(container: ParentNode, text: string) {
  const found = Array.from(container.querySelectorAll("button")).find(item => item.textContent === text);
  if (!found) throw new Error(`Button not found: ${text}`);
  return found;
}

function assertImmediatelyAbove(alert: Element, action: Element) {
  expect(alert.parentElement).toBe(action.parentElement?.parentElement);
  expect(alert.nextElementSibling).toBe(action.parentElement);
}

describe("profile operation feedback", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    updateProfile.mockResolvedValue({});
    requestEmail.mockResolvedValue({});
    deleteAccount.mockResolvedValue({});
    (useQuery as unknown as jest.Mock).mockImplementation(query => ({
      data: query === ACCOUNT_PROFILE_QUERY ? profile : currentEmail,
      refetch
    }));
    (useMutation as unknown as jest.Mock).mockImplementation(query => {
      const [error, setError] = useState<Error | null>(null);
      const operation = query === UPDATE_ACCOUNT_PROFILE_MUTATION ? updateProfile
        : query === REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION ? requestEmail : deleteAccount;
      return [async (options: unknown) => {
        setError(null);
        try { return await operation(options); }
        catch (err) { setError(err as Error); throw err; }
      }, { error }];
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<ProfilePage />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("keeps save and password successes beside their own buttons", async () => {
    await act(async () => { button(container, "saveButton").click(); });
    const saveAlert = Array.from(container.querySelectorAll('[role="alert"]')).find(item => item.textContent === "successUpdated")!;
    assertImmediatelyAbove(saveAlert, button(container, "saveButton"));

    act(() => button(container, "security.changePasswordButton").click());
    act(() => button(container, "complete password change").click());
    const passwordAlert = Array.from(container.querySelectorAll('[role="alert"]')).find(item => item.textContent === "changePassword.success")!;
    assertImmediatelyAbove(passwordAlert, button(container, "security.changePasswordButton"));
    expect(container.contains(saveAlert)).toBe(true);
    act(() => button(container, "security.changePasswordButton").click());
    expect(container.textContent).not.toContain("changePassword.success");
  });

  it("shows a failed save above save without an unhandled rejection", async () => {
    updateProfile.mockRejectedValueOnce(new Error("failed"));
    await act(async () => { button(container, "saveButton").click(); });
    const alert = Array.from(container.querySelectorAll('[role="alert"]')).find(item => item.textContent?.includes("Something went wrong"))!;
    assertImmediatelyAbove(alert, button(container, "saveButton"));
    expect(container.textContent).not.toContain("successUpdated");
  });

  it("shows email request failure above the request action and success beside the email field", async () => {
    const input = container.querySelector<HTMLInputElement>('input[type="email"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "new@example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    requestEmail.mockRejectedValueOnce(new Error("failed"));
    await act(async () => { button(container, "emailChange.sendConfirmationButton").click(); });
    const alert = Array.from(container.querySelectorAll('[role="alert"]')).find(item => item.textContent === "emailChange.error")!;
    assertImmediatelyAbove(alert, button(container, "emailChange.sendConfirmationButton"));
    await act(async () => { button(container, "emailChange.sendConfirmationButton").click(); });
    expect(container.textContent).toContain("emailChange.pendingNote");
    expect(container.textContent).not.toContain("emailChange.error");
    expect(input.value).toBe("me@example.com");
  });

  it("keeps account deletion errors in the confirmation dialog above its actions", async () => {
    deleteAccount.mockRejectedValueOnce(new Error("failed"));
    act(() => button(container, "dangerZone.deleteAccountButton").click());
    const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => checkbox.click());
    await act(async () => { button(document, "dangerZone.confirmDeleteButton").click(); });
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain("Something went wrong");
    expect(dialog.querySelector('[role="alert"]')!.compareDocumentPosition(button(document, "dangerZone.confirmDeleteButton")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(useMutation).toHaveBeenCalledWith(DELETE_MY_ACCOUNT_MUTATION);
  });
});