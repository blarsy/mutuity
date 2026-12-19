/** @jest-environment jsdom */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  getAmountForIntensityPosition,
  getIntensityPositionForAmount,
  getIntensityRangeLabel,
  getIntensityZoneForAmount,
  VerticalIntensityPicker
} from "../../src/components/VerticalIntensityPicker";
import type { IntensityZone } from "../../src/components/IntensityPicker";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it("maps normalized positions to integer Topes within each level range", () => {
  expect(getAmountForIntensityPosition("leg_up", 0.38)).toBe(38);
  expect(getAmountForIntensityPosition("leg_up", 0)).toBe(1);
  expect(getAmountForIntensityPosition("leg_up", 1)).toBe(99);
  expect(getAmountForIntensityPosition("sharing", 0)).toBe(100);
  expect(getAmountForIntensityPosition("sharing", 1)).toBe(999);
  expect(getAmountForIntensityPosition("commitment", 0)).toBe(1000);
  expect(getAmountForIntensityPosition("commitment", 1)).toBe(4999);
  expect(getAmountForIntensityPosition("rare_contribution", 0)).toBe(5000);
  expect(getAmountForIntensityPosition("rare_contribution", 1)).toBe(20000);
  expect(getAmountForIntensityPosition("rare_contribution", 1.5)).toBe(20000);
  expect(getIntensityPositionForAmount("rare_contribution", 12500)).toBe(0.5);
  expect(getIntensityZoneForAmount(100)).toBe("sharing");
  expect(getIntensityZoneForAmount(1000)).toBe("commitment");
  expect(getIntensityZoneForAmount(5000)).toBe("rare_contribution");
  expect(getIntensityRangeLabel("rare_contribution")).toBe("5000–20000");
});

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

  function ControlledPicker() {
    const [value, setValue] = useState<IntensityZone>("sharing");
    const [position, setPosition] = useState<number | null>(null);
    return <VerticalIntensityPicker value={value} position={position} onChange={(zone, nextPosition) => {
      onChange(zone, nextPosition);
      setValue(zone);
      setPosition(nextPosition);
    }} />;
  }

  try {
    await act(async () => { root.render(<ControlledPicker />); });
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(container.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe("intensity.pickerLabel");
    expect(buttons).toHaveLength(4);
    expect(buttons.map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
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
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(button.querySelector('[data-testid="intensity-click-indicator"]')).not.toBeNull();
      expect(button.querySelector('[data-testid="intensity-click-indicator"]')?.getAttribute("data-position-percent"))
        .toBe(String(position * 100));
    }
    expect(onChange).toHaveBeenCalledTimes(4);
    expect(buttons.map(button => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "true"]);
  } finally {
    act(() => root.unmount());
    container.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  }
});