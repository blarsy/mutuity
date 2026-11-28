/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { ChangePasswordDialog } from "../../src/features/auth/ChangePasswordDialog";
import { changePassword } from "../../src/features/auth/auth.api";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("../../src/features/auth/auth.api", () => ({ changePassword: jest.fn() }));

it("keeps password errors outside the scrollable content, directly above the dialog actions", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (changePassword as jest.Mock).mockRejectedValueOnce(new Error("Password rejected"));
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<ChangePasswordDialog disablePortal open onClose={() => undefined} />));
  for (const [testId, value] of [
    ["change-password-current-input", "oldpassword"],
    ["change-password-new-input", "newpassword"],
    ["change-password-confirm-input", "newpassword"]
  ]) {
    const input = container.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="change-password-confirm"]')!.click(); });
  const alert = container.querySelector('[data-testid="change-password-error"]')!;
  expect(alert.textContent).toBe("Password rejected");
  expect(alert.parentElement!.nextElementSibling!.contains(container.querySelector('[data-testid="change-password-confirm"]'))).toBe(true);
  act(() => root.unmount());
  container.remove();
});