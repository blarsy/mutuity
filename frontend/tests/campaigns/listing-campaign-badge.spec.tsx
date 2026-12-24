import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mockNeedDetail } from "../../src/stories/fixtures/listings";

const mockUseQuery = jest.fn();
jest.mock("@apollo/client/react", () => ({ useQuery: mockUseQuery }));
jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({
  t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  i18n: { language: "en" }
}) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => ({ session: { authenticated: false, account: null }, status: "ready" }) }));
jest.mock("../../src/features/chat/StartConversationDialog", () => ({ StartConversationButton: () => null }));
jest.mock("../../src/features/needs/NeedClaimDialog", () => ({ NeedClaimDialog: () => null }));
jest.mock("../../src/features/resources/ResourceBidDialog", () => ({ ResourceBidDialog: () => null }));
jest.mock("../../src/features/ui/AvatarIconButton", () => ({ AvatarIconButton: () => null }));
jest.mock("../../src/components/IntensityPicker", () => ({ IntensityDisplay: () => null }));
jest.mock("../../src/components/richText/RichTextContent", () => ({ RichTextContent: () => null }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: () => null, Map: () => null, Marker: () => null }));

const { ResourceDetailPage } = require("../../src/features/resources/ResourceDetailPage");
const NeedDetailsPage = require("../../src/pages/needs/[needId]").default;
const resource = { id: "resource", creatorAccountId: "creator", title: "Resource", isActive: true,
  imageUrls: [], categoryLabels: [], createdAt: "2026-01-01", expiresAt: null };
const campaign = { id: "campaign", title: "Community Garden", startAt: "2025-01-01", endAt: "2027-01-01" };

describe("listing campaign badge", () => {
  let campaigns: typeof campaign[];
  let linked: boolean;
  let resourceImages: string[];
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-06-01"));
    campaigns = [campaign];
    linked = true;
    resourceImages = [];
    mockUseQuery.mockReset().mockImplementation((query: { definitions: Array<{ name?: { value: string } }> }) => {
      switch (query.definitions[0].name?.value) {
        case "PublicListingState": return { data: { publicListingState: "ACTIVE" } };
        case "ResourceDetailWithState": return { data: { publicListingState: "ACTIVE", resourceById: { ...resource, imageUrls: resourceImages } }, refetch: jest.fn() };
        case "PublicNeedCampaignFilter": return { data: { allCampaigns: { nodes: campaigns }, publicCampaignNeedLinks: { nodes: linked ? [{ campaignId: "campaign", needId: mockNeedDetail.id }] : [] } } };
        case "PublicResourceCampaignFilter": return { data: { allCampaigns: { nodes: campaigns }, publicCampaignResourceLinks: { nodes: linked ? [{ campaignId: "campaign", resourceId: resource.id }] : [] } } };
        default: return { data: {}, refetch: jest.fn() };
      }
    });
  });
  afterEach(() => jest.useRealTimers());

  const render = (kind: "need" | "resource", withImage = false) => {
    resourceImages = withImage ? ["/photo.jpg"] : [];
    return kind === "need"
      ? renderToStaticMarkup(createElement(NeedDetailsPage, { needId: mockNeedDetail.id, initialNeed: { ...mockNeedDetail, imageUrls: resourceImages } }))
      : renderToStaticMarkup(createElement(ResourceDetailPage, { resourceId: resource.id }));
  };

  it.each(["need", "resource"] as const)("shows a compact square placeholder on the %s without a photo or campaign", kind => {
    linked = false;
    const html = render(kind);
    expect(html).toContain(kind === "need" ? "detail.noImage" : "detail.noImageYet");
    expect(html).toContain("ImageOutlinedIcon");
    expect(html).toContain("max-width:200px");
    expect(html).toContain("aspect-ratio:1/1");
  });

  it.each(["need", "resource"] as const)("keeps the full-size photo on the %s", kind => {
    const html = render(kind, true);
    expect(html).toContain("/photo.jpg");
    expect(html).toContain("max-width:520px");
    expect(html).not.toContain("ImageOutlinedIcon");
  });

  it.each(["need", "resource"] as const)("shows an accessible public campaign link on the %s even without a photo", kind => {
    const html = render(kind);
    expect(html).toContain('href="/campaigns/campaign"');
    expect(html).toContain("takes part in the campaign");
    expect(html).toContain("Community Garden");
    expect(html).toContain('/topela/notifications/campaign.svg');
    expect(html).toContain("rotate(15deg)");
  });

  it("keeps the need image and campaign link as separate interactive elements", () => {
    const html = render("need", true);
    expect(html).toContain('/photo.jpg');
    expect(html).toContain('href="/campaigns/campaign"');
  });

  it.each(["need", "resource"] as const)("hides the %s badge without a public accepted link", kind => {
    linked = false;
    expect(render(kind)).not.toContain('href="/campaigns/campaign"');
  });

  it.each(["need", "resource"] as const)("hides the %s badge before start and at or after the end", kind => {
    campaigns = [{ ...campaign, startAt: "2026-07-01" }];
    expect(render(kind)).not.toContain('href="/campaigns/campaign"');
    campaigns = [{ ...campaign, endAt: "2026-06-01" }];
    expect(render(kind)).not.toContain('href="/campaigns/campaign"');
  });
});