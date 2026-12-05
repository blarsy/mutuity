/** @jest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import Head from "next/head";
import initHeadManager from "next/dist/client/head-manager";
import { HeadManagerContext } from "next/dist/shared/lib/head-manager-context.shared-runtime";
import { readdirSync } from "fs";
import { join } from "path";

import i18n from "../../src/i18n";
import { normalizePageRoute, PageTitle, pageTitleKeys } from "../../src/features/shared/PageTitle";
import NotFoundPage from "../../src/pages/404";
import ServerErrorPage from "../../src/pages/500";
import en from "../../src/locales/en/pageTitles.json";
import fr from "../../src/locales/fr/pageTitles.json";

function routesIn(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.isDirectory()) return routesIn(join(dir, entry.name), `${prefix}/${entry.name}`);
    if (!entry.name.endsWith(".tsx") || entry.name === "_app.tsx") return [];
    const name = entry.name.slice(0, -4);
    return [name === "index" ? prefix || "/" : `${prefix}/${name}`];
  });
}

describe("page title coverage", () => {
  it("maps every Next.js page, including legacy app routes", () => {
    const routes = routesIn(join(process.cwd(), "src/pages"));
    expect(routes.filter(route => !pageTitleKeys[normalizePageRoute(route)])).toEqual([]);
  });

  it("provides every mapped title and admin section in both languages", () => {
    for (const key of Object.values(pageTitleKeys)) {
      expect(en[key as keyof typeof en]).toBeTruthy();
      expect(fr[key as keyof typeof fr]).toBeTruthy();
    }
    expect(Object.keys(en.adminSections).sort()).toEqual(Object.keys(fr.adminSections).sort());
  });
});

describe("browser titles", () => {
  let root: Root;
  let container: HTMLDivElement;
  let manager: ReturnType<typeof initHeadManager>;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.head.innerHTML = '<meta name="next-head-count" content="0">';
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    manager = initHeadManager();
    await i18n.changeLanguage("fr");
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render(pathname: string, section?: string, child?: React.ReactNode) {
    await act(async () => root.render(
      <I18nextProvider i18n={i18n}>
        <HeadManagerContext.Provider value={manager}>
          <PageTitle pathname={pathname} section={section} />
          {child}
        </HeadManagerContext.Provider>
      </I18nextProvider>
    ));
    expect(document.querySelectorAll("title")).toHaveLength(1);
  }

  it("updates titles on navigation, language switches and admin section changes", async () => {
    await render("/app/needs/manage");
    expect(document.title).toBe("Mes besoins | Tope-là");
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(document.title).toBe("My needs | Tope-là");
    await render("/app/admin/[section]", "campaigns");
    expect(document.title).toBe("Administration: Campaigns | Tope-là");
    await render("/app/admin/[section]", "unrecognized-private-value");
    expect(document.title).toBe("Administration | Tope-là");
    await render("/app/notifications");
    expect(document.title).toBe("Notifications | Tope-là");
  });

  it("allows an entity title to override the fallback and restores it when unavailable", async () => {
    await render("/app/resources/[resourceId]", undefined, <Head><title>Garden | Tope-là</title></Head>);
    expect(document.title).toBe("Garden | Tope-là");
    await render("/app/resources/[resourceId]");
    expect(document.title).toBe("Ressource | Tope-là");
    await render("/app/needs/[needId]");
    expect(document.title).toBe("Besoin | Tope-là");
  });

  it("overrides Next's default error title for 404 and 500 pages", async () => {
    await render("/404", undefined, <NotFoundPage />);
    expect(document.title).toBe("Page introuvable | Tope-là");
    await act(async () => { await i18n.changeLanguage("en"); });
    expect(document.title).toBe("Page not found | Tope-là");
    await render("/500", undefined, <ServerErrorPage />);
    expect(document.title).toBe("Error | Tope-là");
  });
});