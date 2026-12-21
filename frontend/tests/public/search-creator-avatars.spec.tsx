/** @jest-environment jsdom */
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { Kind } from "graphql";
import { act } from "react";
import { createRoot } from "react-dom/client";
import PublicNeedsPage from "../../src/features/needs/PublicNeedsPage";
import PublicResourcesPage from "../../src/features/resources/PublicResourcesPage";
import { useListingCreatorAvatars } from "../../src/features/shared/useListingCreatorAvatars";

const push = jest.fn();
jest.mock("next/router", () => ({ useRouter: () => ({ push: (...args: unknown[]) => push(...args) }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({
  t: (key: string) => key,
  i18n: { language: "en" }
}) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { authenticated: false, account: null }, status: "ready" }) }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: ({ children }: { children: React.ReactNode }) => children, useApiIsLoaded: () => false }));
jest.mock("../../src/features/needs/locationFallback", () => ({
  ...jest.requireActual("../../src/features/needs/locationFallback"),
  getBrowserLocation: () => Promise.resolve(null)
}));

const avatarUrl = "https://example.com/alice.jpg";
const listings = [
  { id: "one", creatorAccountId: "alice-id", creatorDisplayName: "Alice Smith", title: "First", intensity: "SHARING", imageUrls: [] },
  { id: "two", creatorAccountId: "alice-id", creatorDisplayName: "Alice Smith", title: "Second", intensity: "SHARING", imageUrls: [] },
  { id: "three", creatorAccountId: "bob-id", creatorDisplayName: "Bob", title: "Third", intensity: "SHARING", imageUrls: [] }
];

describe("public search creator avatars", () => {
  const originalImage = global.Image;
  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    push.mockReset();
    // MUI's Avatar preloads images before inserting the img element.
    global.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) { queueMicrotask(() => this.onload?.()); }
    } as unknown as typeof Image;
  });
  afterEach(() => {
    global.Image = originalImage;
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  it.each([
    ["needs", PublicNeedsPage, "PublicNeeds", "searchNeeds"],
    ["resources", PublicResourcesPage, "PublicResources", "searchResources"]
  ] as const)("shows %s creator photos and falls back to initials", async (_kind, Page, operationName, field) => {
    const avatarCalls: Record<string, unknown>[] = [];
    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(operation => new Observable(observer => {
        if (operation.operationName === "ListingCreatorAvatars") {
          avatarCalls.push(operation.variables);
          const definition = operation.query.definitions.find(def => def.kind === Kind.OPERATION_DEFINITION);
          const data: Record<string, unknown> = {};
          if (definition?.kind === Kind.OPERATION_DEFINITION) {
            for (const selection of definition.selectionSet.selections) {
              if (selection.kind !== Kind.FIELD || !selection.alias) continue;
              const value = selection.arguments?.[0]?.value;
              if (value?.kind !== Kind.VARIABLE) continue;
              const id = operation.variables[value.name.value];
              data[selection.alias.value] = { __typename: "Account", id, avatarUrl: id === "alice-id" ? avatarUrl : null };
            }
          }
          observer.next({ data });
        } else {
          const data = operation.operationName === operationName ? { [field]: { nodes: listings } }
            : operation.operationName === "ResourceCategoryOptions" ? { allResourceCategories: { nodes: [] } }
            : { allCampaigns: { nodes: [] } };
          observer.next({ data });
        }
        observer.complete();
      }))
    });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => { root.render(<ApolloProvider client={client}><Page /></ApolloProvider>); });
      expect(avatarCalls).toEqual([{ id0: "alice-id", id1: "bob-id" }]);
      expect(container.querySelectorAll(`img[alt="Alice Smith"][src="${avatarUrl}"]`)).toHaveLength(2);
      const bob = container.querySelector('button[aria-label="Bob"]');
      expect(bob?.textContent).toBe("BO");
      expect(bob?.querySelector("img")).toBeNull();
      await act(async () => { (container.querySelector('button[aria-label="Alice Smith"]') as HTMLButtonElement).click(); });
      expect(push).toHaveBeenCalledWith("/accounts/alice-id");
    } finally {
      act(() => root.unmount());
      client.stop();
      container.remove();
    }
  });

  it("keeps missing and failed account lookups as fallbacks when results change", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = new ApolloClient({
      cache: new InMemoryCache(),
      link: new ApolloLink(operation => new Observable(observer => {
        calls.push(operation.variables);
        if (operation.variables.id0 === "error") {
          observer.error(new Error("Account lookup failed"));
        } else {
          observer.next({ data: { creator0: operation.variables.id0 === "missing" ? null : {
            __typename: "Account", id: operation.variables.id0, avatarUrl
          } } });
          observer.complete();
        }
      }))
    });
    function Avatars({ ids }: { ids: string[] }) {
      const avatars = useListingCreatorAvatars(ids);
      return <div>{ids.map(id => <span key={id}>{id}:{avatars.get(id) ?? "fallback"};</span>)}</div>;
    }
    const container = document.createElement("div");
    const root = createRoot(container);
    const render = async (ids: string[]) => {
      await act(async () => { root.render(<ApolloProvider client={client}><Avatars ids={ids} /></ApolloProvider>); });
    };
    try {
      await render([]);
      expect(calls).toHaveLength(0);
      await render(["alice"]);
      expect(container.textContent).toBe(`alice:${avatarUrl};`);
      await render(["missing"]);
      expect(container.textContent).toBe("missing:fallback;");
      await render(["error"]);
      expect(container.textContent).toBe("error:fallback;");
      await render([]);
      expect(container.textContent).toBe("");
      expect(calls).toHaveLength(3);
    } finally {
      act(() => root.unmount());
      client.stop();
    }
  });
});