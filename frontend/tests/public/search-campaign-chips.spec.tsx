/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import PublicNeedsPage from "../../src/features/needs/PublicNeedsPage";
import PublicResourcesPage from "../../src/features/resources/PublicResourcesPage";

jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({
  t: (key: string, options?: { defaultValue?: string; title?: string }) =>
    options?.title ? `${key}: ${options.title}` : options?.defaultValue ?? key,
  i18n: { language: "en" }
}) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { authenticated: false, account: null }, status: "ready" }) }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: React.ReactNode }) => children, useApiIsLoaded: () => false }));
jest.mock("../../src/features/needs/locationFallback", () => ({
  ...jest.requireActual("../../src/features/needs/locationFallback"),
  getBrowserLocation: () => Promise.resolve(null)
}));

const campaigns = [
  { id: "campaign-one", title: "First campaign", startAt: "2020-01-01", endAt: "2100-01-01" },
  { id: "campaign-two", title: "Second campaign", startAt: "2020-01-01", endAt: "2100-01-01" }
];

describe("public search campaign chips", () => {
  it.each([
    ["needs", PublicNeedsPage, "PublicNeeds", "searchNeeds"],
    ["resources", PublicResourcesPage, "PublicResources", "searchResources"]
  ] as const)("removes each %s campaign without reopening the picker", async (_kind, Page, operationName, field) => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const calls: { name: string; variables: Record<string, unknown> }[] = [];
    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(operation => new Observable(observer => {
        calls.push({ name: operation.operationName ?? "", variables: operation.variables });
        const data = operation.operationName === operationName ? { [field]: { nodes: [] } }
          : operation.operationName === "ResourceCategoryOptions" ? { allResourceCategories: { nodes: [] } }
          : { allCampaigns: { nodes: campaigns } };
        observer.next({ data });
        observer.complete();
      }))
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(<ApolloProvider client={client}><Page /></ApolloProvider>); });
      const trigger = container.querySelector('button[aria-haspopup="dialog"][aria-label^="Campaigns:"]') as HTMLButtonElement;
      expect(container.querySelector('[aria-label^="picker.removeCampaign"]')).toBeNull();
      await act(async () => { trigger.click(); });
      const checkboxFor = (title: string) => Array.from(document.querySelectorAll('input[type="checkbox"]')).find(
        input => input.closest("label")?.textContent?.includes(title)
      ) as HTMLInputElement;
      await act(async () => { checkboxFor("First campaign").click(); checkboxFor("Second campaign").click(); });
      const apply = Array.from(document.querySelectorAll("button")).find(button => button.textContent === "picker.confirm")!;
      await act(async () => { apply.click(); });
      const latest = () => calls.filter(call => call.name === operationName).at(-1)?.variables.campaignIds;
      expect(latest()).toEqual(["campaign-one", "campaign-two"]);
      expect(container.querySelector('[aria-label="picker.removeCampaign: First campaign"]')).not.toBeNull();
      expect(container.querySelector('[aria-label="picker.removeCampaign: Second campaign"]')).not.toBeNull();

      const remove = async (title: string) => {
        const chip = container.querySelector(`[aria-label="picker.removeCampaign: ${title}"]`)!;
        const cross = chip.querySelector('[data-testid="CancelIcon"]') as HTMLElement;
        expect(cross).not.toBeNull();
        await act(async () => { cross.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      };
      await remove("First campaign");
      expect(latest()).toEqual(["campaign-two"]);
      expect(container.querySelector('[aria-label="picker.removeCampaign: First campaign"]')).toBeNull();
      expect(container.querySelector('[aria-label="picker.removeCampaign: Second campaign"]')).not.toBeNull();
      client.cache.evict({ id: "ROOT_QUERY", fieldName: field });
      await remove("Second campaign");
      expect(latest()).toEqual([]);
      expect(container.querySelector('[aria-label^="picker.removeCampaign"]')).toBeNull();
      expect(trigger.textContent).toBe("picker.allCampaigns");
    } finally {
      act(() => root.unmount());
      client.stop();
      container.remove();
      delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    }
  });
});