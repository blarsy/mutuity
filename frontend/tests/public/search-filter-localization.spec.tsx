/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import PublicNeedsPage from "../../src/features/needs/PublicNeedsPage";
import PublicResourcesPage from "../../src/features/resources/PublicResourcesPage";

let mockLanguage = "en";
jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: (namespace: string) => ({
  t: (key: string, options?: { defaultValue?: string }) => {
    const locales: Record<string, Record<string, any>> = {
      needs: mockLanguage === "fr" ? require("../../src/locales/fr/needs.json") : require("../../src/locales/en/needs.json"),
      resources: mockLanguage === "fr" ? require("../../src/locales/fr/resources.json") : require("../../src/locales/en/resources.json")
    };
    return key.split(".").reduce((value, part) => value?.[part], locales[namespace] as any) ?? options?.defaultValue ?? key;
  },
  i18n: { language: mockLanguage }
}) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { authenticated: false, account: null }, status: "ready" }) }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: React.ReactNode }) => children, useApiIsLoaded: () => false }));
jest.mock("../../src/features/needs/locationFallback", () => ({
  ...jest.requireActual("../../src/features/needs/locationFallback"), getBrowserLocation: () => Promise.resolve(null)
}));
jest.mock("../../src/features/campaigns/CampaignPicker", () => ({ CampaignPicker: () => null }));

describe("localized search filters", () => {
  it.each([
    ["en", "needs", PublicNeedsPage, ["Object", "Tooling", "Competence", "Multiple people"], ["any", "yes", "no"], "Filters"],
    ["fr", "needs", PublicNeedsPage, ["Objet", "Outillage", "Compétence", "Plusieurs personnes"], ["indifférent", "oui", "non"], "Filtres"],
    ["en", "resources", PublicResourcesPage, ["Product", "Service", "Given", "Exchanged", "Take away", "Delivered"], ["any", "yes", "no"], "Filters"],
    ["fr", "resources", PublicResourcesPage, ["Produit", "Service", "Don", "Échange", "À emporter", "Livraison"], ["indifférent", "oui", "non"], "Filtres"]
  ] as const)("renders every %s %s filter state translated", async (language, _kind, Page, labels, states, heading) => {
    mockLanguage = language;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const client = new ApolloClient({ cache: new InMemoryCache(), link: new ApolloLink(operation => new Observable(observer => {
      const data = operation.operationName === "PublicNeeds" ? { searchNeeds: { nodes: [] } }
        : operation.operationName === "PublicResources" ? { searchResources: { nodes: [] } }
        : operation.operationName === "ResourceCategoryOptions" ? { allResourceCategories: { nodes: [] } }
        : { allCampaigns: { nodes: [] } };
      observer.next({ data }); observer.complete();
    })) });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(<ApolloProvider client={client}><Page /></ApolloProvider>); });
      expect(Array.from(container.querySelectorAll(".MuiTypography-subtitle2")).some(item => item.textContent === heading)).toBe(true);
      for (const label of labels) {
        const findButton = (state: string) => Array.from(container.querySelectorAll("button")).find(button => button.textContent === `${label}: ${state}`);
        for (const state of states) {
          const button = findButton(state);
          expect(button).toBeDefined();
          await act(async () => { button!.click(); });
        }
        expect(findButton(states[0])).toBeDefined();
      }
    } finally {
      act(() => root.unmount()); client.stop(); container.remove();
      delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    }
  });
});