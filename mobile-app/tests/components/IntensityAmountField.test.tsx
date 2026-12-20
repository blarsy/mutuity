import React, { useState } from "react";
import { fireEvent, render, within } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { IntensityAmountField, type IntensityAmountFieldProps } from "../../src/components/IntensityAmountField";
import i18n from "../../src/i18n";

beforeEach(async () => { await i18n.changeLanguage("en"); });

function setup(overrides: Partial<IntensityAmountFieldProps> = {}) {
  const onAmountChange = jest.fn();
  function Host() {
    const [amount, setAmount] = useState<number | "">(overrides.amount ?? 550);
    return <IntensityAmountField amountLabel="Amount" {...overrides} amount={amount} onAmountChange={value => { onAmountChange(value); setAmount(value); }} />;
  }
  return { ...render(<PaperProvider><Host /></PaperProvider>), onAmountChange };
}

it("shows a compact button, not an editable input or inline guide", () => {
  const view = setup();
  expect(view.getByRole("button", { name: "Amount" })).toBeTruthy();
  expect(view.queryByText("Amount")).toBeNull();
  expect(within(view.getByTestId("intensity-amount-field")).queryByTestId("intensity-clear-amount")).toBeNull();
  expect(view.getByTestId("intensity-clear-amount")).toBeEnabled();
  expect(view.getByText("550 Topes")).toBeTruthy();
  expect(view.queryByTestId("intensity-amount")).toBeNull();
  expect(view.queryByTestId("intensity-scale-sharing")).toBeNull();
});

it.each([550, 0])("clears committed amount %i to an empty string without opening the dialog", amount => {
  const view = setup({ amount });
  fireEvent.press(view.getByTestId("intensity-clear-amount"));
  expect(view.onAmountChange).toHaveBeenCalledTimes(1);
  expect(view.onAmountChange).toHaveBeenCalledWith("");
  expect(view.getByText("Set an amount")).toBeTruthy();
  expect(view.queryByText("Amount")).toBeNull();
  expect(view.queryByTestId("intensity-amount-dialog")).toBeNull();
  expect(view.getByTestId("intensity-clear-amount")).toBeDisabled();
});

it.each([
  { amount: "" as const, disabled: false },
  { amount: 550, disabled: true },
  { amount: "" as const, disabled: true }
])("disables clearing for amount '$amount' with disabled=$disabled", overrides => {
  const view = setup(overrides);
  expect(view.getByTestId("intensity-clear-amount")).toBeDisabled();
  fireEvent.press(view.getByTestId("intensity-clear-amount"));
  expect(view.onAmountChange).not.toHaveBeenCalled();
  expect(view.queryByTestId("intensity-amount-dialog")).toBeNull();
});

it("commits precise edits only on Apply and restores the committed value on reopening", () => {
  const view = setup();
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.changeText(view.getByTestId("intensity-amount"), "5000");
  expect(view.onAmountChange).not.toHaveBeenCalled();
  expect(view.getByTestId("intensity-scale-rare_contribution")).toHaveAccessibilityState({ selected: true });
  fireEvent.press(view.getByText("Apply"));
  expect(view.onAmountChange).toHaveBeenCalledWith(5000);
  expect(view.queryByTestId("intensity-amount-dialog")).toBeNull();
  expect(view.getByText("5000 Topes")).toBeTruthy();
  fireEvent.press(view.getByLabelText("Amount"));
  expect(view.getByTestId("intensity-amount")).toHaveProp("value", "5000");
});

it("keeps typed characters visible, flags invalid input, and applies a corrected amount", () => {
  const view = setup({ allowEmpty: true, minimum: 0 });
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.changeText(view.getByTestId("intensity-amount"), "550&");
  expect(view.getByTestId("intensity-amount")).toHaveProp("value", "550&");
  expect(view.getByText("Enter a whole amount between 0 and 20000 Topes.")).toBeTruthy();
  fireEvent.press(view.getByText("Apply"));
  expect(view.onAmountChange).not.toHaveBeenCalled();
  fireEvent.changeText(view.getByTestId("intensity-amount"), "5501");
  expect(view.getByTestId("intensity-amount")).toHaveProp("value", "5501");
  fireEvent.press(view.getByText("Apply"));
  expect(view.onAmountChange).toHaveBeenCalledWith(5501);
});

it("preserves leading zeroes while typing and commits the numeric value", () => {
  const view = setup({ allowEmpty: true, minimum: 0 });
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.changeText(view.getByTestId("intensity-amount"), "00");
  expect(view.getByTestId("intensity-amount")).toHaveProp("value", "00");
  fireEvent.changeText(view.getByTestId("intensity-amount"), "0012");
  expect(view.getByTestId("intensity-amount")).toHaveProp("value", "0012");
  fireEvent.press(view.getByText("Apply"));
  expect(view.onAmountChange).toHaveBeenCalledWith(12);
});

it.each(["cancel", "back"])("discards draft edits on %s", action => {
  const view = setup();
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.changeText(view.getByTestId("intensity-amount"), "3000");
  if (action === "cancel") fireEvent.press(view.getByText("Cancel"));
  else fireEvent(view.UNSAFE_getByType(require("react-native").Modal), "requestClose");
  expect(view.onAmountChange).not.toHaveBeenCalled();
  expect(view.getByText("550 Topes")).toBeTruthy();
  fireEvent.press(view.getByLabelText("Amount"));
  expect(view.getByTestId("intensity-amount")).toHaveProp("value", "550");
});

it("applies an amount chosen on the scale", () => {
  const view = setup();
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.press(view.getByTestId("intensity-scale-leg_up"));
  expect(view.onAmountChange).not.toHaveBeenCalled();
  fireEvent.press(view.getByText("Apply"));
  expect(view.onAmountChange).toHaveBeenCalledWith(50);
});

it.each(["", "0", "-1", "20001", "1.5"])("rejects invalid required draft %s", amount => {
  const view = setup();
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.changeText(view.getByTestId("intensity-amount"), amount);
  fireEvent.press(view.getByText("Apply"));
  expect(view.getByText("Enter a whole amount between 1 and 20000 Topes.")).toBeTruthy();
  expect(view.onAmountChange).not.toHaveBeenCalled();
  expect(view.getByTestId("intensity-amount-dialog")).toBeTruthy();
});

it.each(["", "0"])("allows optional resource draft %s", amount => {
  const view = setup({ allowEmpty: true, minimum: 0 });
  fireEvent.press(view.getByLabelText("Amount"));
  fireEvent.changeText(view.getByTestId("intensity-amount"), amount);
  fireEvent.press(view.getByText("Apply"));
  expect(view.onAmountChange).toHaveBeenCalledWith(amount === "" ? "" : 0);
});

it("shows empty/error states and cannot open while disabled", () => {
  const view = setup({ amount: "", error: true, helperText: "Amount required", disabled: true });
  expect(view.getByText("Set an amount")).toBeTruthy();
  expect(view.getByText("Amount required")).toBeTruthy();
  fireEvent.press(view.getByLabelText("Amount"));
  expect(view.queryByTestId("intensity-amount-dialog")).toBeNull();
});