import React, { useState } from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { MD3DarkTheme, PaperProvider } from "react-native-paper";

import i18n from "../../src/i18n";
import storyMeta, { Default, French } from "../../src/components/VerticalIntensityPicker.stories";
import {
  VerticalIntensityPicker,
  getAmountForIntensityPosition,
  getIntensityPositionForAmount,
  getIntensityRangeLabel,
  getIntensityZoneForAmount,
  type VerticalIntensityPickerProps
} from "../../src/components/VerticalIntensityPicker";

function setup(overrides: Partial<VerticalIntensityPickerProps> = {}) {
  const props: VerticalIntensityPickerProps = {
    value: "sharing", amount: 550, amountLabel: "Tope amount",
    onChange: jest.fn(), onAmountChange: jest.fn(), ...overrides
  };
  return { ...render(<PaperProvider><VerticalIntensityPicker {...props} /></PaperProvider>), props };
}

beforeEach(async () => { await i18n.changeLanguage("en"); });

describe("vertical intensity mappings", () => {
  it.each([
    [1, "leg_up"], [99, "leg_up"], [100, "sharing"], [999, "sharing"],
    [1000, "commitment"], [4999, "commitment"], [5000, "rare_contribution"], [20000, "rare_contribution"]
  ] as const)("maps %s to %s", (amount, zone) => expect(getIntensityZoneForAmount(amount)).toBe(zone));

  it("maps and clamps positions to each stage range", () => {
    expect(getAmountForIntensityPosition("leg_up", -1)).toBe(1);
    expect(getAmountForIntensityPosition("sharing", 0.5)).toBe(550);
    expect(getAmountForIntensityPosition("rare_contribution", 2)).toBe(20000);
    expect(getIntensityPositionForAmount("commitment", 1000)).toBe(0);
    expect(getIntensityPositionForAmount("rare_contribution", 25000)).toBe(1);
    expect(getIntensityRangeLabel("rare_contribution")).toBe("5000–20000");
  });
});

describe("VerticalIntensityPicker", () => {
  it("shows four stages, illustrations, minimum labels and a single marker", () => {
    const view = setup();
    expect(view.getAllByRole("adjustable")).toHaveLength(4);
    expect(view.getByText("Range: 100–999 Topes")).toBeTruthy();
    expect(view.getByText("Coffee cup · Socks · Kitchen utensil")).toBeTruthy();
    expect(view.getByText("5000")).toBeTruthy();
    expect(view.getAllByTestId("intensity-click-indicator")).toHaveLength(1);
  });

  it("maps the measured touch position, including both ends of a stage", () => {
    const view = setup();
    const scale = view.getByTestId("intensity-scale-commitment");
    fireEvent(scale, "layout", { nativeEvent: { layout: { height: 120, width: 64 } } });
    fireEvent.press(scale, { nativeEvent: { locationY: 30 } });
    expect(view.props.onChange).toHaveBeenLastCalledWith("commitment", 0.25);
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith(2000);
    fireEvent.press(scale, { nativeEvent: { locationY: -20 } });
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith(1000);
    fireEvent.press(scale, { nativeEvent: { locationY: 160 } });
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith(4999);
  });

  it("does not make labels, examples or the full row tappable", () => {
    const view = setup();
    fireEvent.press(view.getByText("Level 3"));
    fireEvent.press(view.getByTestId("intensity-stage-commitment"));
    expect(view.props.onChange).not.toHaveBeenCalled();
    expect(view.props.onAmountChange).not.toHaveBeenCalled();
  });

  it("supports screen-reader activation and increment/decrement", () => {
    const view = setup({ value: "leg_up", amount: 50 });
    const scale = view.getByTestId("intensity-scale-rare_contribution");
    fireEvent(scale, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith(12500);
    fireEvent(scale, "accessibilityAction", { nativeEvent: { actionName: "increment" } });
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith(14000);
    fireEvent(scale, "accessibilityAction", { nativeEvent: { actionName: "decrement" } });
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith(11000);
  });

  it("lets precise input update the amount and derived zone without clamping invalid amounts", () => {
    const view = setup();
    const input = view.getByTestId("intensity-amount");
    fireEvent.changeText(input, "5000");
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith("5000");
    expect(view.props.onChange).toHaveBeenLastCalledWith("rare_contribution", 0);
    fireEvent.changeText(input, "25000");
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith("25000");
    expect(view.props.onChange).toHaveBeenLastCalledWith("rare_contribution", 1);
    fireEvent.changeText(input, "");
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith("");
    fireEvent.changeText(input, "not a number");
    expect(view.props.onAmountChange).toHaveBeenLastCalledWith("not a number");
  });

  it("shows no marker for an empty amount and forwards blur and validation", () => {
    const onBlur = jest.fn();
    const view = setup({ amount: "", error: true, helperText: "Enter a positive amount.", onBlur });
    expect(view.queryByTestId("intensity-click-indicator")).toBeNull();
    expect(view.getByText("Enter a positive amount.")).toBeTruthy();
    fireEvent(view.getByTestId("intensity-amount"), "blur");
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("keeps the amount and marker synchronized in a controlled host", () => {
    function Host() {
      const [amount, setAmount] = useState<number | string>(50);
      const [value, setValue] = useState<VerticalIntensityPickerProps["value"]>("leg_up");
      return <VerticalIntensityPicker amountLabel="Amount" amount={amount} value={value} onAmountChange={setAmount} onChange={setValue} />;
    }
    const view = render(<PaperProvider><Host /></PaperProvider>);
    fireEvent.press(view.getByTestId("intensity-scale-sharing"), { nativeEvent: { locationY: 40 } });
    expect(view.getByDisplayValue("550")).toBeTruthy();
    fireEvent.changeText(view.getByTestId("intensity-amount"), "5000");
    expect(view.getByTestId("intensity-scale-rare_contribution")).toHaveAccessibilityState({ selected: true });
    expect(view.getAllByTestId("intensity-click-indicator")).toHaveLength(1);
  });

  it("renders localized copy and a black marker in dark mode", async () => {
    await i18n.changeLanguage("fr");
    const view = render(<PaperProvider theme={MD3DarkTheme}><VerticalIntensityPicker value="leg_up" amount={50} amountLabel="Montant" onChange={() => {}} onAmountChange={() => {}} /></PaperProvider>);
    expect(view.getByText("Niveau 1")).toBeTruthy();
    expect(view.getByText("Fourchette : 1–99 Topes")).toBeTruthy();
    expect(view.getByTestId("intensity-click-arrowhead")).toHaveProp("fill", { type: 0, payload: 0xff000000 });
  });

  it("provides an interactive default story", () => {
    const view = render(<PaperProvider>{Default.render(storyMeta.args)}</PaperProvider>);
    expect(view.getByDisplayValue("550")).toBeTruthy();
    fireEvent.press(view.getByTestId("intensity-scale-leg_up"));
    expect(view.getByDisplayValue("50")).toBeTruthy();
  });

  it("isolates the French story without changing the app language", () => {
    const view = render(<PaperProvider>{French.render!(storyMeta.args, {} as never)}</PaperProvider>);
    expect(view.getByText("Niveau 1")).toBeTruthy();
    expect(i18n.language).toBe("en");
  });
});