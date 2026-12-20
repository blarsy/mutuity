import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MOCK_CREATOR_ACCOUNT_ID, mockNeedDetail } from "../../src/stories/fixtures/listings";

const mockUseAuth = jest.fn();
jest.mock("@apollo/client/react", () => ({ useQuery: () => ({ data: {}, refetch: jest.fn() }) }));
jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next/link", () => ({ __esModule: true, default: "a" }));
jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({ useAuth: () => mockUseAuth() }));
jest.mock("../../src/features/chat/StartConversationDialog", () => ({ StartConversationButton: () => <span>contact-action</span> }));
jest.mock("../../src/features/needs/NeedClaimDialog", () => ({ NeedClaimDialog: () => <span>claim-action</span> }));
jest.mock("../../src/features/ui/AvatarIconButton", () => ({ AvatarIconButton: () => null }));
jest.mock("../../src/components/IntensityPicker", () => ({ IntensityDisplay: () => null }));
jest.mock("../../src/components/richText/RichTextContent", () => ({ RichTextContent: () => null }));
jest.mock("@vis.gl/react-google-maps", () => ({ APIProvider: () => null, Map: () => null, Marker: () => null }));

const NeedDetailsPage = require("../../src/pages/needs/[needId]").default;

describe("need detail owner edit shortcut", () => {
  const render = (need = mockNeedDetail) => renderToStaticMarkup(
    createElement(NeedDetailsPage, { needId: need.id, initialNeed: need })
  );

  it.each([true, false])("shows the editor link for the owner when active is %s", isActive => {
    mockUseAuth.mockReturnValue({ session: { authenticated: true, account: { id: MOCK_CREATOR_ACCOUNT_ID } } });
    const html = render({ ...mockNeedDetail, isActive });

    expect(html).toContain(`href="/needs/create?needId=${mockNeedDetail.id}"`);
    expect(html).toContain("page.editTitle");
    expect(html).not.toContain("contact-action");
    expect(html).not.toContain("claim-action");
  });

  it("keeps contact and claim actions for another authenticated account", () => {
    mockUseAuth.mockReturnValue({ session: { authenticated: true, account: { id: "other" } } });
    const html = render();

    expect(html).not.toContain("/needs/create?needId=");
    expect(html).toContain("contact-action");
    expect(html).toContain("claim-action");
  });

  it("shows the sign-in action rather than the editor to guests", () => {
    mockUseAuth.mockReturnValue({ session: { authenticated: false, account: null } });
    const html = render();

    expect(html).not.toContain("/needs/create?needId=");
    expect(html).toContain("page.signInToContact");
  });
});