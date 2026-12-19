/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { VerticalIntensityPicker } from "../../src/components/VerticalIntensityPicker";
import type { IntensityZone } from "../../src/components/IntensityPicker";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it("reports the clicked zone and reflects the controlled selection", async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onChange = jest.fn();
  const zones: IntensityZone[] = ["leg_up", "sharing", "commitment", "rare_contribution"];
  const expectedAssets = [
    ["/intensities/socks.svg", "/intensities/utensils.svg"],
    ["/intensities/beer.svg", "/intensities/shirt.svg", "/intensities/mug.svg"],
    ["/intensities/bottle-wine.svg", "/intensities/dressshirt.svg", "/intensities/cooking-pot.svg"],
    ["/intensities/bottle-liquor.svg", "/intensities/jacket.svg", "/intensities/microwave.svg"]
  ];

  try {
    await act(async () => { root.render(<VerticalIntensityPicker value="sharing" onChange={onChange} />); });
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(container.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe("intensity.pickerLabel");
    expect(buttons).toHaveLength(4);
    for (const [index, button] of buttons.entries()) {
      expect(button.textContent).toContain(`intensity.${zones[index]}`);
      expect(button.textContent).toContain(`intensity.duration.${zones[index]}`);
      expect(Array.from(button.querySelectorAll("svg[data-testid], img[src^='/intensities/']"))
        .filter(icon => icon.getAttribute("data-testid") !== "CheckCircleIcon" && icon.getAttribute("src") !== "/intensities/clock.svg"))
        .toHaveLength(3);
      expect(Array.from(button.querySelectorAll('img[src^="/intensities/"]'))
        .map(icon => icon.getAttribute("src"))
        .filter(src => src !== "/intensities/clock.svg")).toEqual(expectedAssets[index]);
      expect(button.querySelector('img[src="/intensities/clock.svg"]')).not.toBeNull();
      expect(button.getAttribute("aria-pressed")).toBe(String(index === 1));
      const top = 100;
      const height = 80;
      jest.spyOn(button, "getBoundingClientRect").mockReturnValue({
        top, bottom: top + height, left: 0, right: 100, width: 100, height,
        x: 0, y: top, toJSON: () => ({})
      } as DOMRect);
      const position = (index + 1) / 5;
      await act(async () => {
        button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientY: top + height * position }));
      });
      expect(onChange).toHaveBeenLastCalledWith(zones[index], position);
      expect(button.querySelector('[data-testid="intensity-click-indicator"]')).not.toBeNull();
      expect(button.querySelector('[data-testid="intensity-click-indicator"]')?.getAttribute("data-position-percent"))
        .toBe(String(position * 100));
    }
    expect(onChange).toHaveBeenCalledTimes(4);
    // Clicks do not change the visual state until the parent updates the value.
    expect(buttons[1].getAttribute("aria-pressed")).toBe("true");
    await act(async () => { root.render(<VerticalIntensityPicker value="rare_contribution" onChange={onChange} />); });
    expect(buttons.map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "true"]);
  } finally {
    act(() => root.unmount());
    container.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  }
});