/** @jest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import initHeadManager from "next/dist/client/head-manager";
import { HeadManagerContext } from "next/dist/shared/lib/head-manager-context.shared-runtime";
import type { DocumentNode } from "graphql";

import ResourceDetailRoute from "../../src/pages/resources/[resourceId]";
import GrantClaimPage from "../../src/pages/grants/[id]";
import CampaignModerationPage from "../../src/pages/campaigns/[campaignId]/moderation";
import { PageTitle } from "../../src/features/shared/PageTitle";
import en from "../../src/locales/en/campaigns.json";
import fr from "../../src/locales/fr/campaigns.json";
import enTitles from "../../src/locales/en/pageTitles.json";
import frTitles from "../../src/locales/fr/pageTitles.json";

let mockQuery: Record<string, unknown> = {};
let mockResult: Record<string, unknown> = {};
let mockLanguage: "en" | "fr" = "en";
let mockAuth = { isChecking: false, isRedirecting: false };
const mockClaimGrant = jest.fn();
const mockReportWriteError = jest.fn();

jest.mock("../../src/monitoring/writeErrors", () => ({ reportWriteError: (...args: unknown[]) => mockReportWriteError(...args) }));

jest.mock("next/router", () => ({ useRouter: () => ({ query: mockQuery, push: jest.fn() }) }));
jest.mock("react-i18next", () => ({ useTranslation: (namespace: string) => ({
  t: (key: string) => namespace === "pageTitles"
    ? (mockLanguage === "en" ? enTitles : frTitles)[key as keyof typeof enTitles]
    : key === "moderationNotes.pageTitle" ? (mockLanguage === "en" ? en : fr).moderationNotes.pageTitle : key,
  i18n: { language: mockLanguage }
}) }));
jest.mock("@apollo/client/react", () => ({
  useQuery: (document: DocumentNode) => {
    const operation = document.definitions.find(definition => definition.kind === "OperationDefinition");
    const name = operation?.kind === "OperationDefinition" ? operation.name?.value : undefined;
    if (name === "PublicListingState") return { data: { publicListingState: "ACTIVE" } };
    if (name === "ResourceDetailWithState") return { refetch: jest.fn(), ...mockResult, data: { ...(mockResult.data as object), publicListingState: "ACTIVE" } };
    return ["GetGrantForClaim", "CampaignModerationDetails"].includes(name ?? "")
      ? { refetch: jest.fn(), ...mockResult } : { data: {}, refetch: jest.fn() };
  },
  useMutation: () => [mockClaimGrant, { loading: false }]
}));
jest.mock("../../src/features/auth/requireAuth", () => ({ useRequireAuth: () => mockAuth }));
jest.mock("../../src/features/auth/AuthProvider", () => ({
  useAuth: () => ({ session: { authenticated: false, account: null }, status: "ready" })
}));
jest.mock("../../src/components/PageContainer", () => ({ PageContainer: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock("../../src/features/campaigns/CampaignModerationHistory", () => ({ CampaignModerationHistory: () => null }));
jest.mock("../../src/features/campaigns/CampaignListingPreviewDialog", () => ({ CampaignListingPreviewDialog: () => null }));
jest.mock("../../src/features/campaigns/CampaignListingRejectionDialog", () => ({ CampaignListingRejectionDialog: () => null }));
jest.mock("../../src/components/richText/RichTextEditor", () => ({ RichTextEditor: () => null }));
jest.mock("../../src/components/richText/RichTextContent", () => ({ RichTextContent: () => null }));
jest.mock("../../src/components/ImageUploadField", () => ({ ImageUploadField: () => null }));
jest.mock("../../src/features/chat/StartConversationDialog", () => ({ StartConversationButton: () => null }));
jest.mock("../../src/features/resources/ResourceBidDialog", () => ({ ResourceBidDialog: () => null }));
jest.mock("../../src/features/ui/AvatarIconButton", () => ({ AvatarIconButton: () => null }));
jest.mock("../../src/components/IntensityPicker", () => ({ IntensityDisplay: () => null }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: () => null, Map: () => null, Marker: () => null }));

const resource = { id: "one", title: "Garden & tools", creatorAccountId: "owner", isActive: true,
  imageUrls: [], categoryLabels: [], createdAt: "2026-01-01", expiresAt: null };
const grant = { id: "one", title: "Community grant", awardedTokenAmount: 10 };
const campaign = { id: "one", title: "Community garden", theme: "Garden", moderationStatus: "APPROVED",
  createdAt: "2026-01-01", startAt: "2026-01-01", airdropAt: "2026-01-02", endAt: "2099-01-01",
  rewardsMultiplier: 5, airdropAmount: 3500 };

describe("client detail browser titles", () => {
  let container: HTMLDivElement;
  let root: Root;
  let manager: ReturnType<typeof initHeadManager>;
  const render = async (Page: () => JSX.Element, pathname: string) => {
    await act(async () => {
      root.render(<HeadManagerContext.Provider value={manager}>
        <PageTitle pathname={pathname} />
        <Page />
      </HeadManagerContext.Provider>);
    });
  };

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.head.innerHTML = '<meta name="next-head-count" content="0">';
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    manager = initHeadManager();
    mockLanguage = "en";
    mockClaimGrant.mockReset();
    mockReportWriteError.mockReset();
    mockAuth = { isChecking: false, isRedirecting: false };
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it.each([
    ["resource", ResourceDetailRoute, "resourceId", "resourceById", resource, "Garden & tools | Tope-là", "/app/resources/[resourceId]", "Resource | Tope-là"],
    ["grant", GrantClaimPage, "id", "getGrantForClaim", grant, "Community grant | Tope-là", "/app/grants/[id]", "Grant | Tope-là"],
    ["campaign", CampaignModerationPage, "campaignId", "campaignById", campaign, "Campaign moderation: Community garden | Tope-là", "/app/campaigns/[campaignId]/moderation", "Campaign moderation | Tope-là"]
  ] as const)("uses only the current loaded %s title and restores fallback during transitions", async (_kind, Page, routeKey, field, entity, expected, pathname, fallback) => {
    const dataFor = (value: object | null) => ({ [field]: field === "getGrantForClaim" ? { nodes: value ? [value] : [] } : value });
    mockQuery = { [routeKey]: "one" };
    mockResult = { data: dataFor(entity), loading: false };
    await render(Page, pathname);
    expect(document.title).toBe(expected);
    expect(document.querySelectorAll("title")).toHaveLength(1);

    mockQuery = { [routeKey]: "two" };
    await render(Page, pathname);
    expect(document.title).toBe(fallback);
    expect(container.textContent).not.toContain(entity.title);

    mockResult = { data: dataFor({ ...entity, id: "two", title: "New name" }), loading: true };
    await render(Page, pathname);
    expect(document.title).toBe(fallback);
    mockResult = { ...mockResult, loading: false };
    await render(Page, pathname);
    expect(document.title).toBe(_kind === "campaign"
      ? "Campaign moderation: New name | Tope-là" : "New name | Tope-là");
    mockResult = { data: dataFor({ ...entity, id: "two", title: "<script>alert(1)</script> & friends" }), loading: false };
    await render(Page, pathname);
    expect(document.title).toContain("<script>alert(1)</script> & friends | Tope-là");
    expect(document.head.querySelector("script")).toBeNull();
    mockResult = { ...mockResult, loading: false, error: new Error("Unavailable") };
    await render(Page, pathname);
    expect(document.title).toBe(fallback);
    mockResult = { data: dataFor({ ...entity, id: "two", title: "  " }), loading: false };
    await render(Page, pathname);
    expect(document.title).toBe(fallback);
    mockResult = { data: dataFor(null), loading: false };
    await render(Page, pathname);
    expect(document.title).toBe(fallback);
    mockQuery = {};
    mockResult = { data: dataFor(entity), loading: false };
    await render(Page, pathname);
    expect(document.title).toBe(fallback);
  });

  it("updates the moderation prefix when the language or campaign title changes", async () => {
    mockQuery = { campaignId: "one" };
    mockResult = { data: { campaignById: campaign }, loading: false };
    await render(CampaignModerationPage, "/app/campaigns/[campaignId]/moderation");
    expect(document.title).toBe("Campaign moderation: Community garden | Tope-là");
    mockLanguage = "fr";
    mockResult = { data: { campaignById: { ...campaign, title: "Nouveau jardin" } }, loading: false };
    await render(CampaignModerationPage, "/app/campaigns/[campaignId]/moderation");
    expect(document.title).toBe("Modération de la campagne: Nouveau jardin | Tope-là");
  });

  it("does not reveal a grant title while authentication is pending or redirecting", async () => {
    mockQuery = { id: "one" };
    mockResult = { data: { getGrantForClaim: { nodes: [grant] } }, loading: false };
    for (const auth of [{ isChecking: true, isRedirecting: false }, { isChecking: false, isRedirecting: true }]) {
      mockAuth = auth;
      await render(GrantClaimPage, "/app/grants/[id]");
      expect(document.title).toBe("Grant | Tope-là");
    }
  });

  it("reports a failed grant claim and displays an error without navigating", async () => {
    mockQuery = { id: "one" };
    mockResult = { data: { getGrantForClaim: { nodes: [grant] } }, loading: false };
    const error = new Error("network failed");
    mockClaimGrant.mockRejectedValueOnce(error);
    await render(GrantClaimPage, "/app/grants/[id]");
    const button = [...container.querySelectorAll("button")].find(item => item.textContent?.includes("claimButton"));
    expect(button).toBeTruthy();
    await act(async () => { button!.click(); });
    expect(mockReportWriteError).toHaveBeenCalledWith("grant-claim-failed", error);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Something went wrong");
    expect(container.textContent).toContain("claimButton");
  });
});