/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ApolloClient, ApolloLink, InMemoryCache, Observable } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";
import type { GetServerSidePropsContext } from "next";

import NeedPage, { getServerSideProps as needProps } from "../../src/pages/needs/[needId]";
import AccountPage, { getServerSideProps as accountProps } from "../../src/pages/accounts/[accountId]";
import { ResourceDetailPage } from "../../src/features/resources/ResourceDetailPage";
import { fetchServerGraphql } from "../../src/features/shared/serverGraphql";
import { mockNeedDetail, mockAccountDetail, mockAccountNeeds, mockAccountResources } from "../../src/stories/fixtures/listings";

const { renderToStaticMarkup } = require("react-dom/server.node") as typeof import("react-dom/server");

let mockAuth = { status: "anonymous", session: { authenticated: false, account: null as { id: string } | null } };
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => mockAuth }));
jest.mock("../../src/features/shared/serverGraphql", () => ({ fetchServerGraphql: jest.fn(), getLanguageFromHeaders: () => "en" }));
jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("next/head", () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));
jest.mock("../../src/features/campaigns/ListingCampaignBadge", () => ({ useListingCampaign: () => null, ListingCampaignBadge: () => null }));
jest.mock("../../src/features/contribution/GiftTokensButton", () => ({ GiftTokensButton: () => null }));
jest.mock("../../src/features/ui/AvatarIconButton", () => ({ AvatarIconButton: () => null }));
jest.mock("../../src/components/IntensityPicker", () => ({ IntensityDisplay: () => null }));
jest.mock("../../src/components/richText/RichTextContent", () => ({ RichTextContent: () => null }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: () => null, Map: () => null, Marker: () => null }));

const id = "00000000-0000-0000-0000-000000000001";
const context = (key: string) => ({ params: { [key]: id }, req: { headers: {} } } as unknown as GetServerSidePropsContext);

describe("public deletion SSR", () => {
  beforeEach(() => jest.mocked(fetchServerGraphql).mockReset());

  it("returns only the deleted account flag and never requests profile or listings", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: "DELETED" });
    const result = await accountProps(context("accountId"));
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
    expect(jest.mocked(fetchServerGraphql).mock.calls[0][0]).toContain("publicAccountState(pId: $id)");
    expect(result).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [], deleted: true } });
    const html = renderToStaticMarkup(<AccountPage accountId={id} deleted initialAccount={mockAccountDetail} initialNeeds={mockAccountNeeds} initialResources={mockAccountResources} />);
    expect(html).toContain("publicAccount.deleted");
    expect(html).not.toContain(mockAccountDetail.displayName);
    expect(html).not.toContain(mockAccountNeeds[0].title);
    expect(html).not.toContain("og:title");
    expect(html).toContain("noindex");
  });

  it("does not fetch account data on status error, and does not call it deleted", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce(null);
    const result = await accountProps(context("accountId"));
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [] } });
  });

  it.each([null, "OTHER"])("does not request account details or infer deletion for initial state %s", async state => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: state });
    expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [] } });
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
  });

  it.each([null, "OTHER"])("discards account details for final state %s", async state => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: "ACTIVE" }).mockResolvedValueOnce({
      publicAccountState: "ACTIVE", accountById: { ...mockAccountDetail, id }, allNeeds: { nodes: mockAccountNeeds }, allResources: { nodes: mockAccountResources }
    }).mockResolvedValueOnce({ publicAccountState: state });
    expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [] } });
  });

  it("discards account data if deletion is detected in the detail request", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: "ACTIVE" }).mockResolvedValueOnce({
      publicAccountState: "DELETED", accountById: mockAccountDetail,
      allNeeds: { nodes: mockAccountNeeds }, allResources: { nodes: mockAccountResources }
    });
    expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [], deleted: true } });
  });

  it("rechecks deletion after a stale or missing account detail", async () => {
    for (const account of [mockAccountDetail, null]) {
      jest.mocked(fetchServerGraphql).mockReset()
        .mockResolvedValueOnce({ publicAccountState: "ACTIVE" })
        .mockResolvedValueOnce({ publicAccountState: "ACTIVE", accountById: account, allNeeds: { nodes: mockAccountNeeds }, allResources: { nodes: mockAccountResources } })
        .mockResolvedValueOnce({ publicAccountState: "DELETED" });
      expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [], deleted: true } });
    }
  });

  it("fails closed if the final account check fails", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: "ACTIVE" }).mockResolvedValueOnce({
      publicAccountState: "ACTIVE", accountById: mockAccountDetail, allNeeds: { nodes: mockAccountNeeds }, allResources: { nodes: mockAccountResources }
    }).mockRejectedValueOnce(new Error("offline"));
    expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [] } });
  });

  it("does not render stale listing props for an unavailable or anonymized account", () => {
    for (const account of [null, { ...mockAccountDetail, externalSubject: "deleted-123" }]) {
      const html = renderToStaticMarkup(<AccountPage accountId={id} initialAccount={account} initialNeeds={mockAccountNeeds} initialResources={mockAccountResources} />);
      expect(html).not.toContain(mockAccountNeeds[0].title);
      expect(html).not.toContain(mockAccountResources[0].title);
      expect(html).toContain(account ? "publicAccount.deleted" : "publicAccount.unavailable");
    }
  });

  it("extracts only deletion status from a real partial GraphQL response", async () => {
    const originalFetch = global.fetch;
    const actual = jest.requireActual<typeof import("../../src/features/shared/serverGraphql")>("../../src/features/shared/serverGraphql");
    jest.mocked(fetchServerGraphql).mockImplementation(actual.fetchServerGraphql);
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { publicAccountState: "ACTIVE" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { publicAccountState: "DELETED", accountById: mockAccountDetail, allNeeds: { nodes: mockAccountNeeds } }, errors: [{ message: "field failed" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { publicAccountState: "DELETED" } }) }) as jest.Mock;
    try {
      expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [], deleted: true } });
      expect(global.fetch).toHaveBeenCalledTimes(3);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("discards non-deleted partial account details and checks status again", async () => {
    const originalFetch = global.fetch;
    const actual = jest.requireActual<typeof import("../../src/features/shared/serverGraphql")>("../../src/features/shared/serverGraphql");
    jest.mocked(fetchServerGraphql).mockImplementation(actual.fetchServerGraphql);
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { publicAccountState: "ACTIVE" } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { publicAccountState: "ACTIVE", accountById: mockAccountDetail }, errors: [{ message: "field failed" }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { publicAccountState: "DELETED" } }) }) as jest.Mock;
    try {
      expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [], deleted: true } });
      expect(global.fetch).toHaveBeenCalledTimes(3);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("does not infer deletion from a partial response or a missing account", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: "ACTIVE" })
      .mockResolvedValueOnce(null).mockResolvedValueOnce({ publicAccountState: "ACTIVE" });
    expect(await accountProps(context("accountId"))).toEqual({ props: { accountId: id, initialAccount: null, initialNeeds: [], initialResources: [] } });
  });

  it("never fetches a deleted need on the server", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: "DELETED" });
    expect(await needProps(context("needId"))).toEqual({ props: { needId: id, initialNeed: null, deleted: true } });
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
    expect(jest.mocked(fetchServerGraphql).mock.calls[0][1]).toEqual({ kind: "need", id });
  });

  it("does not treat a failed status check as deletion", async () => {
    jest.mocked(fetchServerGraphql).mockRejectedValueOnce(new Error("offline"));
    expect(await needProps(context("needId"))).toEqual({ notFound: true });
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
  });

  it("discards a need when the second status check detects deletion", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: "ACTIVE" }).mockResolvedValueOnce({ publicListingState: "DELETED", needById: mockNeedDetail });
    expect(await needProps(context("needId"))).toEqual({ props: { needId: id, initialNeed: null, deleted: true } });
  });

  it("rechecks need status after stale or missing detail", async () => {
    for (const need of [mockNeedDetail, null]) {
      jest.mocked(fetchServerGraphql).mockReset().mockResolvedValueOnce({ publicListingState: "ACTIVE" })
        .mockResolvedValueOnce({ publicListingState: "ACTIVE", needById: need })
        .mockResolvedValueOnce({ publicListingState: "DELETED" });
      expect(await needProps(context("needId"))).toEqual({ props: { needId: id, initialNeed: null, deleted: true } });
    }
  });

  it("keeps an unavailable need route for a client-side owner lookup without fetching SSR details", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: "UNAVAILABLE" });
    expect(await needProps(context("needId"))).toEqual({ props: { needId: id, initialNeed: null, ownerLookupOnly: true } });
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
  });

  it.each([null, "OTHER"])("does not request need details for initial state %s", async state => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: state });
    expect(await needProps(context("needId"))).toEqual({ notFound: true });
    expect(fetchServerGraphql).toHaveBeenCalledTimes(1);
  });

  it("discards stale need details and allows an owner lookup if the final state is unavailable", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: "ACTIVE" })
      .mockResolvedValueOnce({ publicListingState: "ACTIVE", needById: { ...mockNeedDetail, id } })
      .mockResolvedValueOnce({ publicListingState: "UNAVAILABLE" });
    expect(await needProps(context("needId"))).toEqual({ props: { needId: id, initialNeed: null, ownerLookupOnly: true } });
  });

  it("does not serialize an inactive need paired with an active state", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: "ACTIVE" })
      .mockResolvedValueOnce({ publicListingState: "ACTIVE", needById: { ...mockNeedDetail, id, isActive: false } })
      .mockResolvedValueOnce({ publicListingState: "ACTIVE" });
    expect(await needProps(context("needId"))).toEqual({ props: { needId: id, initialNeed: null, ownerLookupOnly: true } });
  });

  it.each([null, "OTHER"])("does not return stale need details after final state %s", async state => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicListingState: "ACTIVE" })
      .mockResolvedValueOnce({ publicListingState: "ACTIVE", needById: { ...mockNeedDetail, id } })
      .mockResolvedValueOnce({ publicListingState: state });
    expect(await needProps(context("needId"))).toEqual({ notFound: true });
  });

  it("marks SSR responses private and non-cacheable", async () => {
    const setHeader = jest.fn();
    jest.mocked(fetchServerGraphql).mockResolvedValue({ publicAccountState: "DELETED", publicListingState: "DELETED" });
    await accountProps({ ...context("accountId"), res: { setHeader } } as unknown as GetServerSidePropsContext);
    await needProps({ ...context("needId"), res: { setHeader } } as unknown as GetServerSidePropsContext);
    expect(setHeader).toHaveBeenCalledTimes(2);
    expect(setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  });

  it("loads normal account and need details only after their successful status checks", async () => {
    jest.mocked(fetchServerGraphql).mockResolvedValueOnce({ publicAccountState: "ACTIVE" }).mockResolvedValueOnce({
      publicAccountState: "ACTIVE", accountById: { ...mockAccountDetail, id }, allNeeds: { nodes: mockAccountNeeds }, allResources: { nodes: mockAccountResources }
    }).mockResolvedValueOnce({ publicAccountState: "ACTIVE" });
    expect(await accountProps(context("accountId"))).toMatchObject({ props: { initialAccount: { ...mockAccountDetail, id }, initialNeeds: mockAccountNeeds } });
    jest.mocked(fetchServerGraphql).mockReset().mockResolvedValueOnce({ publicListingState: "ACTIVE" }).mockResolvedValueOnce({ publicListingState: "ACTIVE", needById: { ...mockNeedDetail, id } }).mockResolvedValueOnce({ publicListingState: "ACTIVE" });
    expect(await needProps(context("needId"))).toMatchObject({ props: { initialNeed: { ...mockNeedDetail, id } } });
    expect(fetchServerGraphql).toHaveBeenCalledTimes(3);
  });
});

describe("public deletion client requests", () => {
  let root: Root;
  let container: HTMLDivElement;
  let client: ApolloClient;
  let operations: string[];
  let respond: (name: string) => Record<string, unknown> | Error;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockAuth = { status: "anonymous", session: { authenticated: false, account: null } };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    operations = [];
    respond = () => ({});
    client = new ApolloClient({ cache: new InMemoryCache(), link: new ApolloLink(operation => new Observable(observer => {
      const name = operation.operationName ?? "";
      operations.push(name);
      const value = respond(name);
      if (value instanceof Error) observer.error(value);
      else { observer.next({ data: value }); observer.complete(); }
    })) });
  });
  afterEach(() => { act(() => root.unmount()); client.stop(); container.remove(); });

  async function render(node: React.ReactNode) {
    await act(async () => { root.render(<ApolloProvider client={client}>{node}</ApolloProvider>); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 25)); });
  }

  it("renders a deleted need for a guest without requesting detail", async () => {
    await render(<NeedPage needId={id} initialNeed={null} deleted />);
    expect(container.textContent).toBe("detail.deleted");
    expect(operations).toEqual([]);
  });

  it("keeps an unavailable need hidden for a guest", async () => {
    await render(<NeedPage needId={id} initialNeed={null} ownerLookupOnly />);
    expect(operations).toEqual([]);
    expect(container.textContent).toBe("form.notFound");
    expect(container.innerHTML).toContain("noindex");
  });

  it.each([true, false])("shows an unverified owner's need with actual state for active=%s", async isActive => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: isActive ? "ACTIVE" : "DELETED", needById: { ...mockNeedDetail, id, title: "Owner need", creatorAccountId: "owner", isActive } } : {};
    await render(<NeedPage needId={id} initialNeed={null} ownerLookupOnly />);
    expect(container.textContent).toContain("Owner need");
    expect(container.innerHTML).toContain("noindex");
  });

  it("recovers an unverified owner's deleted need after anonymous SSR and auth bootstrap", async () => {
    jest.mocked(fetchServerGraphql).mockReset().mockResolvedValueOnce({ publicListingState: "UNAVAILABLE" });
    const result = await needProps(context("needId"));
    if (!("props" in result)) throw new Error("Expected owner fallback props");
    const props = await result.props;
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: "DELETED", needById: { ...mockNeedDetail, id, title: "Owner need", creatorAccountId: "owner", isActive: false } } : {};
    mockAuth = { status: "loading", session: { authenticated: false, account: null } };
    await render(<NeedPage {...props} />);
    expect(container.textContent).toBe("detail.loading");
    expect(operations).toEqual([]);
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    await render(<NeedPage {...props} />);
    expect(container.textContent).toContain("Owner need");
    expect(container.innerHTML).toContain("noindex");
  });

  it("does not expose an unavailable need from a deleted account even to an apparent owner", async () => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: "UNAVAILABLE", needById: null } : {};
    await render(<NeedPage needId={id} initialNeed={null} ownerLookupOnly />);
    expect(container.textContent).toBe("form.notFound");
  });

  it("hides an unavailable need from a nonowner even if the state changes to active", async () => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "other" } } };
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: "ACTIVE", needById: { ...mockNeedDetail, id, title: "Owner need", creatorAccountId: "owner" } } : {};
    await render(<NeedPage needId={id} initialNeed={null} ownerLookupOnly />);
    expect(container.textContent).not.toContain("Owner need");
  });

  it.each(["ACTIVE", "DELETED"])("displays a deleted need to its creator when its combined state is %s", async state => {
    const need = { ...mockNeedDetail, id, title: "Private need", creatorAccountId: "owner", isActive: false };
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: state, needById: need } : {};
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    await render(<NeedPage needId={id} initialNeed={null} deleted />);
    expect(operations).toContain("PublicNeedDetailSSR");
    expect(container.textContent).toContain("Private need");
    expect(container.textContent).toContain("detail.archivedNotice");
    expect(container.innerHTML).not.toContain("og:title");
  });

  it.each(["ACTIVE", "DELETED"])("does not display a deleted need returned for a nonowner with state %s", async state => {
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: state, needById: { ...mockNeedDetail, id, title: "Private need", creatorAccountId: "owner" } } : {};
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "other" } } };
    await render(<NeedPage needId={id} initialNeed={null} deleted />);
    expect(container.textContent).toBe(state === "DELETED" ? "detail.deleted" : "form.notFound");
    expect(container.innerHTML).not.toContain("Private need");
  });

  it("clears the previous owner's need when the deleted route changes", async () => {
    const otherId = "00000000-0000-0000-0000-000000000002";
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: "ACTIVE", needById: { ...mockNeedDetail, id, title: "First private need", creatorAccountId: "owner", isActive: false } } : {};
    await render(<NeedPage needId={id} initialNeed={null} deleted />);
    expect(container.textContent).toContain("First private need");
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: "DELETED", needById: { ...mockNeedDetail, id: otherId, title: "Second private need", creatorAccountId: "other", isActive: false } } : {};
    await render(<NeedPage needId={otherId} initialNeed={null} deleted />);
    expect(container.textContent).toBe("detail.deleted");
    expect(container.textContent).not.toContain("First private need");
  });

  it("shows a lookup error instead of a deleted notice when owner fallback fails", async () => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = () => new Error("offline");
    await render(<NeedPage needId={id} initialNeed={null} deleted />);
    expect(container.textContent).toBe("detail.stateError");
  });

  it("does not request a deleted resource for a guest", async () => {
    respond = name => name === "PublicListingState" ? { publicListingState: "DELETED" } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(operations).toEqual(["PublicListingState"]);
    expect(container.textContent).toBe("detail.deleted");
  });

  it.each(["UNAVAILABLE", null, "OTHER"])("does not request resource details for initial state %s", async state => {
    respond = name => name === "PublicListingState" ? { publicListingState: state } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(operations).toEqual(["PublicListingState"]);
    expect(container.textContent).toBe(state === "UNAVAILABLE" ? "detail.notAvailable" : "detail.stateError");
  });

  it.each([true, false])("shows an owner's unavailable or expired resource with actual owner state for active=%s", async isActive => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "UNAVAILABLE" } : name === "ResourceDetailWithState"
      ? { publicListingState: isActive ? "ACTIVE" : "DELETED", resourceById: { id, creatorAccountId: "owner", title: "Owner resource", isActive, expiresAt: "2000-01-01T00:00:00Z", imageUrls: [], categoryLabels: [], createdAt: "2026-01-01" } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toContain("Owner resource");
    expect(container.innerHTML).toContain("noindex");
  });

  it.each(["ACTIVE", "UNAVAILABLE"])("does not reveal an unavailable resource to a nonowner with detail state %s", async state => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "other" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "UNAVAILABLE" } : name === "ResourceDetailWithState"
      ? { publicListingState: state, resourceById: { id, creatorAccountId: "owner", title: "Owner resource", isActive: true } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toBe("detail.notAvailable");
  });

  it("does not reveal a deleted account's unavailable resource to an apparent owner", async () => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "UNAVAILABLE" } : name === "ResourceDetailWithState"
      ? { publicListingState: "UNAVAILABLE", resourceById: null } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toBe("detail.notAvailable");
  });

  it("clears viewer-scoped active resource data when authentication changes", async () => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "ACTIVE" } : name === "ResourceDetailWithState"
      ? { publicListingState: "ACTIVE", resourceById: { id, creatorAccountId: "owner", title: "Owner resource", isActive: true, imageUrls: [], categoryLabels: [], createdAt: "2026-01-01" } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toContain("Owner resource");
    mockAuth = { status: "loading", session: { authenticated: false, account: null } };
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toBe("detail.loading");
    mockAuth = { status: "anonymous", session: { authenticated: false, account: null } };
    respond = name => name === "PublicListingState" ? { publicListingState: "UNAVAILABLE" } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toBe("detail.notAvailable");
  });

  it.each(["ACTIVE", "DELETED"])("allows the resource creator to see a deleted detail with combined state %s", async state => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "DELETED" } : name === "ResourceDetailWithState"
      ? { publicListingState: state, resourceById: { id, creatorAccountId: "owner", title: "Private resource", isActive: false, imageUrls: [], categoryLabels: [], createdAt: "2026-01-01" } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(operations).toContain("ResourceDetailWithState");
    expect(container.textContent).toContain("Private resource");
    expect(container.textContent).toContain("detail.inactiveWarning");
    expect(container.innerHTML).not.toContain("<title>Private resource");
  });

  it.each(["ACTIVE", "DELETED"])("hides a deleted resource returned to a nonowner with combined state %s", async state => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "other" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "DELETED" } : name === "ResourceDetailWithState"
      ? { publicListingState: state, resourceById: { id, creatorAccountId: "owner", title: "Private resource", isActive: false } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(operations).toContain("ResourceDetailWithState");
    expect(container.textContent).toBe(state === "DELETED" ? "detail.deleted" : "detail.notAvailable");
    expect(container.innerHTML).not.toContain("Private resource");
  });

  it("loads an active resource after its successful status check", async () => {
    respond = name => name === "PublicListingState" ? { publicListingState: "ACTIVE" } : name === "ResourceDetailWithState"
      ? { publicListingState: "ACTIVE", resourceById: { id, creatorAccountId: "owner", title: "Public resource", isActive: true, imageUrls: [], categoryLabels: [], createdAt: "2026-01-01" } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(operations.slice(0, 2)).toEqual(["PublicListingState", "ResourceDetailWithState"]);
    expect(container.textContent).toContain("Public resource");
  });

  it("does not show an inactive resource to a guest when detail state is stale", async () => {
    respond = name => name === "PublicListingState" ? { publicListingState: "ACTIVE" } : name === "ResourceDetailWithState"
      ? { publicListingState: "ACTIVE", resourceById: { id, creatorAccountId: "owner", title: "Private resource", isActive: false, imageUrls: [] } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toBe("detail.notAvailable");
  });

  it("allows the owner to see a resource deleted between the state and detail requests", async () => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "ACTIVE" } : name === "ResourceDetailWithState"
      ? { publicListingState: "DELETED", resourceById: { id, creatorAccountId: "owner", title: "Private resource", isActive: false, imageUrls: [], categoryLabels: [], createdAt: "2026-01-01" } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toContain("Private resource");
    expect(container.innerHTML).toContain("noindex");
  });

  it("clears an old resource when navigating to a deleted listing", async () => {
    const otherId = "00000000-0000-0000-0000-000000000002";
    respond = name => name === "PublicListingState" ? { publicListingState: "ACTIVE" } : name === "ResourceDetailWithState"
      ? { publicListingState: "ACTIVE", resourceById: { id, creatorAccountId: "owner", title: "Old resource", isActive: true, imageUrls: [], categoryLabels: [], createdAt: "2026-01-01" } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toContain("Old resource");
    respond = name => name === "PublicListingState" ? { publicListingState: "DELETED" } : {};
    await render(<ResourceDetailPage resourceId={otherId} />);
    expect(container.textContent).toBe("detail.deleted");
    expect(container.textContent).not.toContain("Old resource");
  });

  it("fails closed rather than marking a status error deleted", async () => {
    respond = () => new Error("offline");
    await render(<ResourceDetailPage resourceId={id} />);
    expect(operations).toEqual(["PublicListingState"]);
    expect(container.textContent).toBe("detail.stateError");
  });

  it.each(["DELETED", "UNAVAILABLE", null, "OTHER"])("discards resource details when the detail state becomes %s", async state => {
    respond = name => name === "PublicListingState" ? { publicListingState: "ACTIVE" } : name === "ResourceDetailWithState"
      ? { publicListingState: state, resourceById: { id, creatorAccountId: "owner", title: "Stale private resource", isActive: true } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).not.toContain("Stale private resource");
    expect(container.textContent).toBe(state === "DELETED" ? "detail.deleted" : state === "UNAVAILABLE" ? "detail.notAvailable" : "detail.stateError");
  });

  it.each(["UNAVAILABLE", null, "OTHER"])("does not leak an owner need if its new state is %s", async state => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicNeedDetailSSR" ? { publicListingState: state, needById: { ...mockNeedDetail, id, creatorAccountId: "owner", title: "Stale private need" } } : {};
    await render(<NeedPage needId={id} initialNeed={null} deleted />);
    expect(container.textContent).toBe(state === "UNAVAILABLE" ? "form.notFound" : "detail.stateError");
    expect(container.textContent).not.toContain("Stale private need");
  });

  it.each(["UNAVAILABLE", null, "OTHER"])("does not leak an owner resource if its combined state is %s", async state => {
    mockAuth = { status: "authenticated", session: { authenticated: true, account: { id: "owner" } } };
    respond = name => name === "PublicListingState" ? { publicListingState: "DELETED" } : name === "ResourceDetailWithState"
      ? { publicListingState: state, resourceById: { id, creatorAccountId: "owner", title: "Stale private resource", isActive: false } } : {};
    await render(<ResourceDetailPage resourceId={id} />);
    expect(container.textContent).toBe(state === "UNAVAILABLE" ? "detail.notAvailable" : "detail.stateError");
    expect(container.textContent).not.toContain("Stale private resource");
  });
});