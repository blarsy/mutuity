import React from "react";
import { render } from "@testing-library/react-native";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { AccountPublicProfileScreen } from "../../src/screens/profile/AccountPublicProfileScreen";
import { fetchPublicProfileWithState } from "../../src/services/graphql/profile";
import { fetchPublicAccountState } from "../../src/services/graphql/publicDeletionState";
import en from "../../src/i18n/locales/en/common.json";
import fr from "../../src/i18n/locales/fr/common.json";

jest.mock("../../src/services/graphql/profile", () => ({ fetchPublicProfileWithState: jest.fn() }));
jest.mock("../../src/services/graphql/publicDeletionState", () => ({ ...jest.requireActual("../../src/services/graphql/publicDeletionState"), fetchPublicAccountState: jest.fn() }));

it.each([["en", "This account has been deleted."], ["fr", "Ce compte a été supprimé."]])(
  "localizes the deleted account in %s without profile data", async (language, message) => {
    (fetchPublicAccountState as jest.Mock).mockReset().mockResolvedValue("DELETED");
    (fetchPublicProfileWithState as jest.Mock).mockReset();
    const i18n = createInstance();
    void i18n.init({ lng: language, initAsync: false, defaultNS: "common", resources: { en: { common: en }, fr: { common: fr } } });
    const screen = render(<I18nextProvider i18n={i18n}><AccountPublicProfileScreen accountId="account" /></I18nextProvider>);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(fetchPublicProfileWithState).not.toHaveBeenCalled();
  }
);