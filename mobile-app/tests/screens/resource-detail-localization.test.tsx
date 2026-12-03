import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { PaperProvider } from "react-native-paper";
import { ResourceDetailScreen } from "../../src/screens/resources/ResourceDetailScreen";
import type { ResourceDetailItem } from "../../src/services/graphql/resources";
import { submitResourceBid } from "../../src/services/graphql/bids";
import en from "../../src/i18n/locales/en/common.json";
import fr from "../../src/i18n/locales/fr/common.json";

jest.mock("../../src/assets/img/CHAT.svg", () => () => null);
jest.mock("../../src/components/TokenAmount", () => ({ TokenAmount: () => null }));
jest.mock("../../src/services/realtime/useTokenBalance", () => ({ useTokenBalance: () => ({ balance: null, loading: false, error: null }) }));
jest.mock("../../src/services/graphql/resources", () => ({ fetchResourceById: jest.fn() }));
jest.mock("../../src/services/graphql/bids", () => ({ submitResourceBid: jest.fn() }));

const resource: ResourceDetailItem = {
  id: "resource", title: "Tools", description: "Garden tools", creatorAccountId: "owner", creatorDisplayName: "Nora",
  creatorAvatarUrl: null, createdAt: "2026-10-10T12:00:00Z", expiresAt: null, isActive: true, isProduct: true,
  isService: false, canBeTakenAway: true, canBeDelivered: false, canBeExchanged: true, canBeGifted: false,
  locationLabel: "", latitude: null, longitude: null, defaultTokenAmount: 12, categoryLabels: ["Tools"], imageUrls: []
};

function renderResource(language: string, item = resource) {
  const i18n = createInstance();
  void i18n.init({ lng: language, initAsync: false, defaultNS: "common", resources: { en: { common: en }, fr: { common: fr } } });
  return render(
    <I18nextProvider i18n={i18n}>
      <PaperProvider>
        <ResourceDetailScreen resourceId={item.id} resource={item} currentAccountId="bidder" tokenBalance={20} />
      </PaperProvider>
    </I18nextProvider>
  );
}

it("renders French resource fields, bid form, and validation messages", async () => {
  const screen = renderResource("fr");
  expect(screen.getByText("Adresse")).toBeTruthy();
  expect(screen.getByText("Catégories")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Faire une offre" }));
  expect(await screen.findByText("Créer une offre")).toBeTruthy();
  expect(screen.getByLabelText("Montant en Topes")).toBeTruthy();
  expect(screen.getByLabelText("Valable pendant (heures)")).toBeTruthy();
  expect(screen.getByLabelText("Message (facultatif)")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Montant en Topes"), "0");
  fireEvent.press(screen.getByText("Envoyer"));
  expect(screen.getByText("Saisissez un montant valide en Topes.")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Montant en Topes"), "21");
  fireEvent.press(screen.getByText("Envoyer"));
  expect(screen.getByText("Vous ne pouvez pas proposer plus que votre solde (20).")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Montant en Topes"), "12");
  fireEvent.changeText(screen.getByLabelText("Valable pendant (heures)"), "49");
  fireEvent.press(screen.getByText("Envoyer"));
  expect(screen.getByText("La validité doit être comprise entre 1 et 48 heures.")).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText("Valable pendant (heures)"), "12");
  (submitResourceBid as jest.Mock).mockResolvedValueOnce(undefined);
  fireEvent.press(screen.getByText("Envoyer"));
  await waitFor(() => expect(screen.getByText("Votre offre a été envoyée.")).toBeTruthy());
});

it.each([
  ["en", 5, "in 5 min"], ["fr", 5, "dans 5 min"],
  ["en", -5, "5 min ago"], ["fr", -5, "il y a 5 min"],
  ["en", 120, "in 2 h"], ["fr", 120, "dans 2 h"],
  ["en", -120, "2 h ago"], ["fr", -120, "il y a 2 h"],
  ["en", 1440, "in 1 day"], ["fr", 1440, "dans 1 jour"],
  ["en", -2880, "2 days ago"], ["fr", -2880, "il y a 2 jours"]
])("localizes relative expiration in %s for %i minutes", (language, minutes, expected) => {
  const now = Date.now();
  const screen = renderResource(language, { ...resource, expiresAt: new Date(now + minutes * 60_000).toISOString() });
  expect(screen.getByText(expected)).toBeTruthy();
});