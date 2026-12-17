import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import HomePage from "../../src/pages/index";

jest.mock("next/router", () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock("next/head", () => ({ __esModule: true, default: () => null }));
jest.mock("@apollo/client/react", () => ({ useQuery: () => ({ data: undefined }) }));
jest.mock("../../src/features/auth/AuthProvider", () => ({
  useAuth: () => ({ session: { authenticated: false }, status: "anonymous" })
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } })
}));

describe("landing page actions", () => {
  it("renders matching store and connection links in the top bar and lower page", () => {
    const html = renderToStaticMarkup(createElement(HomePage));
    const logoIndex = html.indexOf('alt="alts.logo"');
    const links = [
      'href="https://play.google.com/store/apps/details?id=com.topela"',
      'href="https://apps.apple.com/be/app/tope-la/id6470202780"',
      'href="/app"'
    ];

    expect(logoIndex).toBeGreaterThan(0);
    for (const link of links) {
      expect(html.split(link)).toHaveLength(3);
      expect(html.indexOf(link)).toBeLessThan(logoIndex);
      expect(html.lastIndexOf(link)).toBeGreaterThan(logoIndex);
    }
    expect(html.match(/>alts.googlePlay<\/span>/g)).toHaveLength(2);
    expect(html.match(/>alts.appStore<\/span>/g)).toHaveLength(2);
    expect(html.match(/<img alt="" src="\/topela\/(?:google-play|app-store)\.svg"/g)).toHaveLength(4);
    expect(html.match(/webVersion.connect/g)).toHaveLength(2);
    expect(html.match(/<a[^>]*target="_blank"[^>]*href="https:\/\/(?:play\.google\.com|apps\.apple\.com)[^"]*"/g)).toHaveLength(4);
  });
});