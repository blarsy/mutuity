/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import { print } from "graphql";
import ManageNeedsPage from "../../src/pages/needs/manage";
import ManageResourcesPage from "../../src/pages/resources/manage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mockPush = jest.fn();
jest.mock("next/router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { account: { id: "owner" } } }) }));
jest.mock("../../src/features/auth/requireAuth", () => ({ useRequireAuth: () => ({ isAuthenticated: true }) }));
jest.mock("../../src/features/ui/NeedCard", () => ({ NeedCard: ({ title, onClick, actions, chips }: any) => <div><button onClick={onClick}>{title}</button>{chips}{actions}</div> }));
jest.mock("../../src/features/ui/ResourceCard", () => ({ ResourceCard: ({ title, onClick, actions, chips }: any) => <div><button onClick={onClick}>{title}</button>{chips}{actions}</div> }));

describe.each(["need", "resource"] as const)("owner %s management", kind => {
  it("retains the deleted card after refetch and reload and opens its detail", async () => {
    let active = true;
    const calls: string[] = [];
    const listing = () => ({ __typename: kind === "need" ? "Need" : "Resource", id: "listing-1", creatorAccountId: "owner", isActive: active, title: "My listing", description: "", location: "", imageUrls: [], categoryLabels: [], intensity: "SHARING", updatedAt: "2026-01-01", createdAt: "2026-01-01" });
    const link = new ApolloLink(operation => new Observable(observer => {
      const name = operation.operationName ?? "";
      calls.push(name);
      if (name.startsWith("My")) {
        const document = print(operation.query);
        expect(document).toContain("creatorAccountId: $creatorAccountId");
        expect(document).not.toContain("isActive: true");
        expect(document).toContain("isActive");
        expect(operation.variables.creatorAccountId).toBe("owner");
        observer.next({ data: { [kind === "need" ? "allNeeds" : "allResources"]: { __typename: "Connection", nodes: [listing()], pageInfo: { __typename: "PageInfo", hasNextPage: false, endCursor: null } } } });
      } else if (name === "ResourceOpenBidCount") {
        observer.next({ data: { allResourceBids: { totalCount: 0 } } });
      } else {
        active = false;
        const field = kind === "need" ? "updateNeedById" : "updateResourceById";
        observer.next({ data: { [field]: { [kind]: listing() } } });
      }
      observer.complete();
    }));
    const client = new ApolloClient({ link, cache: new InMemoryCache() });
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root = createRoot(container);
    const flush = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); };
    try {
      await act(async () => { root.render(<ApolloProvider client={client}>{kind === "need" ? <ManageNeedsPage /> : <ManageResourcesPage />}</ApolloProvider>); });
      await flush();
      const click = async (label: string, last = false) => {
        const buttons = Array.from(document.querySelectorAll("button")).filter(button => button.textContent === label);
        const button = last ? buttons.at(-1) : buttons[0];
        expect(button).toBeTruthy();
        await act(async () => { button!.click(); });
        await flush();
      };
      await click("actions.delete");
      await click("actions.delete", true);
      expect(calls.filter(name => name.startsWith("My")).length).toBeGreaterThanOrEqual(2);
      expect(calls.at(-1)).toMatch(/^My/);
      expect(container.textContent).toContain(kind === "need" ? "detail.availability.VISIBLE_DELETED" : "detail.deleted");
      expect(container.textContent).not.toContain("actions.edit");
      expect(container.textContent).not.toContain("actions.delete");
      await act(async () => { root.unmount(); await client.clearStore(); });
      root = createRoot(container);
      await act(async () => { root.render(<ApolloProvider client={client}>{kind === "need" ? <ManageNeedsPage /> : <ManageResourcesPage />}</ApolloProvider>); });
      await flush();
      expect(container.textContent).toContain(kind === "need" ? "detail.availability.VISIBLE_DELETED" : "detail.deleted");
      expect(container.textContent).not.toContain("actions.delete");
      await click("My listing");
      expect(mockPush).toHaveBeenLastCalledWith(`/${kind === "need" ? "needs" : "resources"}/listing-1`);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.stop();
    }
  });

  it("keeps a deleted later-page item visible after refetch", async () => {
    let active = true;
    let intersect: IntersectionObserverCallback | undefined;
    const originalObserver = global.IntersectionObserver;
    global.IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) { intersect = callback; }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
      root = null;
      rootMargin = "";
      thresholds = [];
    } as typeof IntersectionObserver;
    const variables: Record<string, unknown>[] = [];
    const listing = (index: number) => ({
      __typename: kind === "need" ? "Need" : "Resource", id: `listing-${index}`, creatorAccountId: "owner",
      isActive: index === 10 ? active : true, title: `Listing ${index}`, description: "", location: "",
      imageUrls: [], categoryLabels: [], intensity: "SHARING", updatedAt: "2026-01-01", createdAt: "2026-01-01",
      expiresAt: null, accountByCreatorAccountId: null, proposedTopesAmount: null, objectRequired: false,
      competenceRequired: false, toolingRequired: false, multiplePeopleRequired: false, requiredPeopleCount: null,
      defaultTokenAmount: null, isProduct: true, isService: false, canBeGiven: false, canBeExchanged: false,
      canBeTakenAway: false, canBeDelivered: false
    });
    const link = new ApolloLink(operation => new Observable(observer => {
      if (operation.operationName?.startsWith("My")) {
        variables.push({ ...operation.variables });
        const start = operation.variables.after ? 10 : 0;
        const end = Math.min(start + Number(operation.variables.first), 11);
        observer.next({ data: { [kind === "need" ? "allNeeds" : "allResources"]: {
          __typename: "Connection", nodes: Array.from({ length: end - start }, (_, i) => listing(start + i)),
          pageInfo: { __typename: "PageInfo", hasNextPage: end < 11, endCursor: end < 11 ? "page-1" : null }
        } } });
      } else if (operation.operationName === "ResourceOpenBidCount") {
        observer.next({ data: { allResourceBids: { totalCount: 0 } } });
      } else {
        active = false;
        observer.next({ data: { [kind === "need" ? "updateNeedById" : "updateResourceById"]: { [kind]: listing(10) } } });
      }
      observer.complete();
    }));
    const client = new ApolloClient({ link, cache: new InMemoryCache() });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const flush = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); };
    try {
      await act(async () => { root.render(<ApolloProvider client={client}>{kind === "need" ? <ManageNeedsPage /> : <ManageResourcesPage />}</ApolloProvider>); });
      await flush();
      expect(intersect).toBeDefined();
      await act(async () => { intersect!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver); });
      await flush();
      expect(variables).toHaveLength(2);
      const card = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Listing 10")?.parentElement;
      expect(card).toBeTruthy();
      await act(async () => { Array.from(card!.querySelectorAll("button")).find(button => button.textContent === "actions.delete")!.click(); });
      await flush();
      const deleteButtons = Array.from(document.querySelectorAll("button")).filter(button => button.textContent === "actions.delete");
      await act(async () => { deleteButtons.at(-1)!.click(); });
      await flush();
      expect(variables.at(-1)).toMatchObject({ first: 11 });
      expect(container.textContent).toContain("Listing 10");
      expect(container.textContent).toContain(kind === "need" ? "detail.availability.VISIBLE_DELETED" : "detail.deleted");
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.stop();
      global.IntersectionObserver = originalObserver;
    }
  });
});