/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { print } from "graphql";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import PublicNeedsPage from "../../src/features/needs/PublicNeedsPage";
import PublicResourcesPage from "../../src/features/resources/PublicResourcesPage";
import { PUBLIC_NEEDS_QUERY, PUBLIC_NEED_CAMPAIGN_FILTER_QUERY } from "../../src/features/needs/needs.queries";
import { PUBLIC_RESOURCES_QUERY, PUBLIC_RESOURCE_CAMPAIGN_FILTER_QUERY } from "../../src/features/resources/resources.queries";

jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({
  t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  i18n: { language: "en" }
}) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { authenticated: false, account: null }, status: "ready" }) }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: React.ReactNode }) => children, useApiIsLoaded: () => false }));
jest.mock("../../src/features/needs/locationFallback", () => ({
  ...jest.requireActual("../../src/features/needs/locationFallback"),
  getBrowserLocation: () => Promise.resolve(null)
}));
jest.mock("../../src/components/LocationPicker", () => ({
  LocationPicker: ({ onChange }: { onChange: (value: { address: string; latitude: number; longitude: number }) => void }) => (
    <button onClick={() => onChange({ address: "Chosen address", latitude: 10, longitude: 20 })}>Choose test location</button>
  )
}));
jest.mock("../../src/features/campaigns/CampaignPicker", () => ({
  CampaignPicker: ({ options, selected, onChange }: { options: { id: string; title: string }[]; selected: string[]; onChange: (ids: string[]) => void }) => (
    <div data-testid="campaign-picker">
      <span>{options.map(option => option.title).join(", ")}</span>
      <span data-testid="selected">{selected.join(",")}</span>
      <button onClick={() => onChange([options[0].id])}>Select one campaign</button>
      <button onClick={() => onChange(options.map(option => option.id))}>Select campaigns</button>
      <button onClick={() => onChange([])}>Clear campaigns</button>
    </div>
  )
}));
jest.mock("../../src/features/ui/NeedCard", () => ({ NeedCard: ({ title }: { title: string }) => <div data-testid="result">{title}</div> }));
jest.mock("../../src/features/ui/ResourceCard", () => ({ ResourceCard: ({ title }: { title: string }) => <div data-testid="result">{title}</div> }));

const campaignIds = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
const campaigns = [
  { id: campaignIds[0], title: "Active one", startAt: "2020-01-01", endAt: "2100-01-01" },
  { id: campaignIds[1], title: "Active two", startAt: "2020-01-01", endAt: "2100-01-01" },
  { id: "expired", title: "Expired", startAt: "2020-01-01", endAt: "2021-01-01" },
  { id: "future", title: "Future", startAt: "2100-01-01", endAt: "2101-01-01" }
];

describe("public search campaign selection", () => {
  let container: HTMLDivElement;
  let root: Root;
  let client: ApolloClient;
  let calls: { name: string; variables: Record<string, unknown> }[];

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    calls = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(operation => new Observable(observer => {
        calls.push({ name: operation.operationName ?? "", variables: operation.variables });
        const selected = (operation.variables.campaignIds as string[] | undefined) ?? [];
        const node = {
          id: selected.length ? "server-selected" : "server-all",
          title: selected.length ? "Server selected result" : "Server unfiltered result",
          creatorAccountId: "creator", creatorDisplayName: "Creator", description: null,
          intensity: "SHARING", imageUrls: [], categoryLabels: [], expiresAt: null,
          location: null, createdAt: "2025-01-01"
        };
        const data = operation.operationName === "PublicNeeds" ? { searchNeeds: { nodes: [node] } }
          : operation.operationName === "PublicResources" ? { searchResources: { nodes: [node] } }
          : operation.operationName === "ResourceCategoryOptions" ? { allResourceCategories: { nodes: [] } }
          : { allCampaigns: { nodes: campaigns } };
        observer.next({ data });
        observer.complete();
      }))
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    client.stop();
    container.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  it.each([
    ["needs", PublicNeedsPage, "PublicNeeds", "LinkableCampaignOptions"],
    ["resources", PublicResourcesPage, "PublicResources", "LinkableResourceCampaignOptions"]
  ] as const)("sends %s selection and clears it without filtering server results locally", async (_kind, Page, searchName, optionsName) => {
    await act(async () => { root.render(<ApolloProvider client={client}><Page /></ApolloProvider>); });
    expect(container.querySelector('[data-testid="campaign-picker"]')?.textContent).toContain("Active one, Active two");
    expect(container.textContent).not.toContain("Expired");
    expect(container.textContent).not.toContain("Future");
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe("Server unfiltered result");
    const initialVariables = calls.find(call => call.name === searchName)?.variables;
    expect(initialVariables?.campaignIds).toEqual([]);
    expect(calls.some(call => call.name === optionsName)).toBe(true);
    expect(calls.some(call => /Public(?:Need|Resource)CampaignFilter/.test(call.name))).toBe(false);

    const button = (text: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === text)!;
    await act(async () => { button("Select one campaign").click(); });
    expect(calls.filter(call => call.name === searchName).at(-1)?.variables).toEqual({
      ...initialVariables, campaignIds: [campaignIds[0]]
    });
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe("Server selected result");
    await act(async () => { button("Select campaigns").click(); });
    expect(calls.filter(call => call.name === searchName).at(-1)?.variables).toEqual({ ...initialVariables, campaignIds });
    expect(container.querySelector('[data-testid="selected"]')?.textContent).toBe(campaignIds.join(","));
    // The picker query returns no public links; every server result must still render.
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe("Server selected result");

    await act(async () => { button("Clear campaigns").click(); });
    expect(container.querySelector('[data-testid="selected"]')?.textContent).toBe("");
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe("Server unfiltered result");
  });

  it.each([
    [PUBLIC_NEEDS_QUERY, "searchNeeds"],
    [PUBLIC_RESOURCES_QUERY, "searchResources"]
  ] as const)("declares and forwards the UUID array on %s", (document, field) => {
    const query = print(document as unknown as Parameters<typeof print>[0]);
    expect(query).toMatch(/\$campaignIds:\s*\[UUID\]/);
    expect(query).toMatch(new RegExp(`${field}\\([\\s\\S]*?campaignIds:\\s*\\$campaignIds`));
    expect(query).not.toMatch(/publicCampaign(?:Need|Resource)Links/);
  });

  it.each([
    ["needs", PublicNeedsPage, "PublicNeeds", "searchNeeds"],
    ["resources", PublicResourcesPage, "PublicResources", "searchResources"]
  ] as const)("sends and resets the %s unlocated filter without filtering results locally", async (kind, Page, searchName, field) => {
    await act(async () => { root.render(<ApolloProvider client={client}><Page /></ApolloProvider>); });

    const initialVariables = {
      latitude: 50.6072,
      longitude: 3.3889,
      browserLatitude: null,
      browserLongitude: null,
      searchText: undefined,
      campaignIds: [],
      favorLocalResources: true,
      maxDistanceKm: 50,
      excludeUnlocated: false,
      limitCount: 50,
      ...(kind === "needs" ? {
        multiplePeopleRequired: "NEUTRAL", toolingRequired: "NEUTRAL",
        competenceRequired: "NEUTRAL", objectRequired: "NEUTRAL"
      } : {
        categoryCodes: undefined, isProduct: "NEUTRAL", isService: "NEUTRAL",
        canBeGiven: "NEUTRAL", canBeExchanged: "NEUTRAL",
        canBeTakenAway: "NEUTRAL", canBeDelivered: "NEUTRAL"
      })
    };
    const latestVariables = () => calls.filter(call => call.name === searchName).at(-1)?.variables;
    const button = (text: string) => Array.from(document.body.querySelectorAll("button")).find(item => item.textContent === text)!;
    const checkbox = Array.from(container.querySelectorAll('input[type="checkbox"]')).find(
      item => item.closest("label")?.textContent?.includes("browse.excludeUnlocated")
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(latestVariables()).toEqual(initialVariables);

    await act(async () => { button("Select one campaign").click(); });
    await act(async () => { checkbox.click(); });
    expect(checkbox.checked).toBe(true);
    expect(latestVariables()).toEqual({ ...initialVariables, campaignIds: [campaignIds[0]], excludeUnlocated: true });
    // The test server deliberately returns an unlocated result even when exclusion is requested.
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe("Server selected result");

    client.cache.evict({ id: "ROOT_QUERY", fieldName: field });
    await act(async () => { checkbox.click(); });
    expect(checkbox.checked).toBe(false);
    expect(latestVariables()).toEqual({ ...initialVariables, campaignIds: [campaignIds[0]] });

    await act(async () => { checkbox.click(); });
    const favorLocal = Array.from(container.querySelectorAll('input[type="checkbox"]')).find(
      item => item.closest("label")?.textContent?.includes("browse.favorLocalResources")
    ) as HTMLInputElement;
    await act(async () => { favorLocal.click(); });
    await act(async () => { button("browse.setReferenceLocation").click(); });
    await act(async () => { button("Choose test location").click(); });
    await act(async () => { button("actions.save").click(); });
    expect(container.textContent).toContain("Chosen address");
    expect(latestVariables()).toEqual({
      ...initialVariables, latitude: 10, longitude: 20, campaignIds: [campaignIds[0]],
      favorLocalResources: false, excludeUnlocated: true
    });
    client.cache.evict({ id: "ROOT_QUERY", fieldName: field });
    await act(async () => { button("browse.clearFilters").click(); });
    expect(checkbox.checked).toBe(false);
    expect(favorLocal.checked).toBe(true);
    expect(container.textContent).not.toContain("Chosen address");
    expect(container.querySelector('[data-testid="selected"]')?.textContent).toBe("");
    expect(latestVariables()).toEqual(initialVariables);
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe("Server unfiltered result");
  });

  it.each([
    [PUBLIC_NEEDS_QUERY, "searchNeeds"],
    [PUBLIC_RESOURCES_QUERY, "searchResources"]
  ] as const)("declares and forwards the unlocated Boolean on %s", (document, field) => {
    const query = print(document as unknown as Parameters<typeof print>[0]);
    expect(query).toMatch(/\$excludeUnlocated:\s*Boolean\b/);
    expect(query).toMatch(new RegExp(`${field}\\([\\s\\S]*?excludeUnlocated:\\s*\\$excludeUnlocated`));
  });

  it("retains public link queries for listing badges and other consumers", () => {
    expect(print(PUBLIC_NEED_CAMPAIGN_FILTER_QUERY as unknown as Parameters<typeof print>[0])).toContain("publicCampaignNeedLinks");
    expect(print(PUBLIC_RESOURCE_CAMPAIGN_FILTER_QUERY as unknown as Parameters<typeof print>[0])).toContain("publicCampaignResourceLinks");
  });
});