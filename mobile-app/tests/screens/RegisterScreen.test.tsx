import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";

import i18n from "../../src/i18n";
import en from "../../src/i18n/locales/en/us1.json";
import fr from "../../src/i18n/locales/fr/us1.json";
import { RegisterScreen } from "../../src/screens/auth/RegisterScreen";

function renderRegister(props: Partial<React.ComponentProps<typeof RegisterScreen>> = {}) {
  return render(
    <PaperProvider>
      <RegisterScreen onSubmit={jest.fn()} onDismiss={jest.fn()} {...props} />
    </PaperProvider>
  );
}

describe("RegisterScreen social registration options", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it.each([["en", en], ["fr", fr]] as const)("shows social providers and a localized email divider in %s", async (language, copy) => {
    await i18n.changeLanguage(language);
    const screen = renderRegister({ onSocialSignIn: jest.fn() });

    expect(screen.getByTestId("auth-social-google")).toBeEnabled();
    expect(screen.getByTestId("auth-social-apple")).toBeEnabled();
    expect(screen.getByTestId("auth-register-email-divider")).toHaveTextContent(copy.socialAuthOrCreateWithEmail);
  });

  it("starts the selected social provider flow and reports a recoverable failure", async () => {
    const onSocialSignIn = jest.fn().mockRejectedValue(new Error("Unable to open provider"));
    const screen = renderRegister({ onSocialSignIn });
    fireEvent.changeText(screen.getByTestId("auth-register-full-name"), "New Member");
    fireEvent.changeText(screen.getByTestId("auth-register-email"), "new@example.com");
    fireEvent.changeText(screen.getByTestId("auth-register-password"), "StrongPass123!");
    fireEvent.changeText(screen.getByTestId("auth-register-confirm-password"), "StrongPass123!");

    fireEvent.press(screen.getByTestId("auth-social-google"));
    await waitFor(() => expect(onSocialSignIn).toHaveBeenCalledWith("google"));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(en.socialAuthErrorMessage));
    expect(screen.getByTestId("auth-register-submit")).toBeEnabled();
  });

  it("does not offer another provider after returning from social registration", () => {
    const screen = renderRegister({
      socialContext: {
        provider: "google",
        providerSubject: "google-subject",
        pendingRegistrationToken: "pending-token"
      }
    });

    expect(screen.queryByTestId("auth-social-google")).toBeNull();
    expect(screen.queryByTestId("auth-register-email-divider")).toBeNull();
  });
});
