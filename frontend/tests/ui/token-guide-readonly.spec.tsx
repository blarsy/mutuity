/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { IntensityDisplay } from "../../src/components/IntensityPicker";
import { TokenAmount } from "../../src/components/TokenAmount";
import { TokenExplainerDialog } from "../../src/components/tokenExplainer/TokenExplainerDialog";
import { VerticalIntensityPicker } from "../../src/components/VerticalIntensityPicker";
import enGuide from "../../src/locales/en/contribution.json";
import frGuide from "../../src/locales/fr/contribution.json";
import enScale from "../../src/locales/en/resources.json";
import frScale from "../../src/locales/fr/resources.json";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterAll(() => { delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT; });

function setup() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    render: async (element: React.ReactNode) => { await act(async () => { root.render(element); }); },
    close: () => { act(() => root.unmount()); container.remove(); }
  };
}

it.each([[enGuide, enScale], [frGuide, frScale]])("provides localized guide and scale copy", (guide, scale) => {
  expect(guide.topesGuide.introduction).toBeTruthy();
  expect(guide.topesGuide.examplesDisclaimer).toBeTruthy();
  expect(guide.topesGuide.campaignInvitation).toBeTruthy();
  expect(scale.intensity.amountLabel).toBeTruthy();
  expect(scale.intensity.scaleLabel).toBeTruthy();
  expect(scale.intensity.selectedLevel).toBeTruthy();
  expect(scale.intensity.belowScale).toBeTruthy();
  expect(scale.intensity.aboveScale).toBeTruthy();
});

it.each([
  [1, "leg_up", "0"], [99, "leg_up", "100"], [100, "sharing", "0"],
  [999, "sharing", "100"], [1000, "commitment", "0"], [4999, "commitment", "100"],
  [5000, "rare_contribution", "0"], [20000, "rare_contribution", "100"]
])("renders %i in the correct read-only level", async (amount, zone, position) => {
  const view = setup();
  try {
    await view.render(<VerticalIntensityPicker readOnly amount={amount} />);
    const input = document.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe(String(amount));
    expect(input.readOnly).toBe(true);
    const indicator = document.querySelector(`[data-testid="intensity-stage-${zone}"] [data-testid="intensity-click-indicator"]`);
    expect(indicator?.getAttribute("data-position-percent")).toBe(position);
    expect(document.querySelectorAll("[data-testid='intensity-click-indicator']")).toHaveLength(1);
    expect(document.querySelectorAll('[role="group"] button')).toHaveLength(0);
    expect(document.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe("intensity.scaleLabel");
    expect(document.body.textContent).not.toContain("intensity.pickerInstructions");
  } finally { view.close(); }
});

it.each([[0, "intensity.belowScale", "leg_up", "0"], [25000, "intensity.aboveScale", "rare_contribution", "100"]])(
  "preserves out-of-range amount %i and explains the endpoint", async (amount, explanation, zone, position) => {
    const view = setup();
    try {
      await view.render(<VerticalIntensityPicker readOnly amount={amount} />);
      expect((document.querySelector("input") as HTMLInputElement).value).toBe(String(amount));
      expect(document.body.textContent).toContain(explanation);
      const marker = document.querySelector(`[data-testid="intensity-stage-${zone}"] [data-testid="intensity-click-indicator"]`);
      expect(marker?.getAttribute("data-position-percent")).toBe(position);
    } finally { view.close(); }
  }
);

it("shows both explanations without an amount or marker and dismisses", async () => {
  const view = setup();
  const onClose = jest.fn();
  try {
    await view.render(<TokenExplainerDialog visible onClose={onClose} />);
    expect(document.body.textContent).toContain("topesGuide.introduction");
    expect(document.body.textContent).toContain("topesGuide.examplesDisclaimer");
    expect(document.body.textContent).toContain("topesGuide.campaignInvitation");
    expect(document.querySelector("input")).toBeNull();
    expect(document.querySelector('[data-testid="intensity-click-indicator"]')).toBeNull();
    expect(document.querySelectorAll('[role="group"] button')).toHaveLength(0);
    const close = Array.from(document.querySelectorAll("button")).find(button => button.textContent === "topesGuide.closeButton")!;
    await act(async () => close.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  } finally { view.close(); }
});

it.each([true, false])("opens amount help with showExplainerAmount=%s", async showExplainerAmount => {
  const view = setup();
  try {
    await view.render(<TokenAmount amount={550} showExplainerAmount={showExplainerAmount} />);
    const help = document.querySelector('button[aria-label="topesGuide.openButton"]') as HTMLButtonElement;
    await act(async () => help.click());
    expect(document.body.textContent).toContain("topesGuide.introduction");
    expect(document.body.textContent).toContain("topesGuide.campaignInvitation");
    expect(document.querySelector('[data-testid="intensity-click-indicator"]') !== null).toBe(showExplainerAmount);
    expect(document.querySelector("input") !== null).toBe(showExplainerAmount);
  } finally { view.close(); }
});

it.each([null, 0, 550])("keeps compact listing intensity and help without a gradient for amount %s", async amount => {
  const view = setup();
  try {
    await view.render(<IntensityDisplay compact intensity="COMMITMENT" tokenAmount={amount} />);
    expect(document.body.innerHTML).not.toContain("linear-gradient");
    if (amount === null) expect(document.body.textContent).toContain("intensity.commitment");
    const help = document.querySelector('button[aria-label="topesGuide.openButton"]') as HTMLButtonElement;
    expect(help).not.toBeNull();
    await act(async () => help.click());
    const input = document.querySelector("input") as HTMLInputElement | null;
    expect(input?.value ?? null).toBe(amount === null ? null : String(amount));
    expect(document.querySelector('[data-testid="intensity-click-indicator"]') !== null).toBe(amount !== null);
  } finally { view.close(); }
});