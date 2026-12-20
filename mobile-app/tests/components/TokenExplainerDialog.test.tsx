import React from "react";
import { fireEvent, render, within } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";

import i18n from "../../src/i18n";
import { TokenAmount } from "../../src/components/TokenAmount";
import { PriceSetter } from "../../src/components/primitives/PriceSetter";
import { TokenExplainerDialog } from "../../src/components/tokenExplainer/TokenExplainerDialog";
import { MyEconomicsScreen } from "../../src/screens/economics/MyEconomicsScreen";

function wrap(children: React.ReactNode) {
  return <SafeAreaProvider initialMetrics={initialWindowMetrics}><PaperProvider>{children}</PaperProvider></SafeAreaProvider>;
}

beforeEach(async () => { await i18n.changeLanguage("en"); });

it("shows both explanations and the unmarked read-only scale when no amount is supplied", () => {
  const view = render(wrap(<TokenExplainerDialog visible onClose={jest.fn()} testID="guide" />));
  expect(view.getByText(/Topes express appreciation, not a fixed price/)).toBeTruthy();
  expect(view.getByText(/Explore campaigns and contribute/)).toBeTruthy();
  expect(view.getByText(/illustrations, not fixed values/)).toBeTruthy();
  expect(view.queryByTestId("intensity-amount")).toBeNull();
  expect(view.queryByTestId("intensity-click-indicator")).toBeNull();
  expect(view.queryAllByRole("adjustable")).toHaveLength(0);
  expect(view.queryByText("Amount in this level")).toBeNull();
});

it.each([
  [1, "leg_up"], [99, "leg_up"], [100, "sharing"], [999, "sharing"],
  [1000, "commitment"], [4999, "commitment"], [5000, "rare_contribution"], [20000, "rare_contribution"]
])("shows %i in its correct level without edit actions", (amount, zone) => {
  const view = render(wrap(<TokenExplainerDialog visible onClose={jest.fn()} amount={amount} />));
  expect(view.getByTestId("intensity-amount")).toHaveProp("editable", false);
  expect(view.getByDisplayValue(String(amount))).toBeTruthy();
  expect(within(view.getByTestId(`intensity-stage-${zone}`)).getByTestId("intensity-click-indicator")).toBeTruthy();
  expect(view.getAllByTestId("intensity-click-indicator")).toHaveLength(1);
  expect(view.queryAllByRole("adjustable")).toHaveLength(0);
  expect(view.getByText("Amount in this level")).toBeTruthy();
  expect(view.getByText(/Topes express appreciation/)).toBeTruthy();
  expect(view.getByText(/Explore campaigns and contribute/)).toBeTruthy();
});

it.each([
  [0, "leg_up", /below the scale/],
  [25000, "rare_contribution", /above the scale/]
])("preserves out-of-range amount %i and explains the endpoint marker", (amount, zone, explanation) => {
  const view = render(wrap(<TokenExplainerDialog visible onClose={jest.fn()} amount={amount} />));
  expect(view.getByDisplayValue(String(amount))).toBeTruthy();
  expect(view.getByText(explanation)).toBeTruthy();
  expect(within(view.getByTestId(`intensity-stage-${zone}`)).getByTestId("intensity-click-indicator")).toBeTruthy();
});

it("updates the marker position with the amount and clamps it at the endpoints", () => {
  const view = render(wrap(<TokenExplainerDialog visible onClose={jest.fn()} amount={100} />));
  expect(view.getByTestId("intensity-click-indicator")).toHaveProp("y1", 0);
  view.rerender(wrap(<TokenExplainerDialog visible onClose={jest.fn()} amount={999} />));
  expect(view.getByTestId("intensity-click-indicator")).toHaveProp("y1", 80);
  view.rerender(wrap(<TokenExplainerDialog visible onClose={jest.fn()} amount={25000} />));
  expect(view.getByTestId("intensity-click-indicator")).toHaveProp("y1", 80);
  view.rerender(wrap(<TokenExplainerDialog visible onClose={jest.fn()} />));
  expect(view.queryByTestId("intensity-click-indicator")).toBeNull();
  expect(view.queryByTestId("intensity-amount")).toBeNull();
});

it("uses French copy and closes via the close control", async () => {
  await i18n.changeLanguage("fr");
  const close = jest.fn();
  const view = render(wrap(<TokenExplainerDialog visible onClose={close} amount={550} />));
  expect(view.getByText(/Les Topes expriment une appréciation/)).toBeTruthy();
  expect(view.getByText(/Explorez les campagnes/)).toBeTruthy();
  expect(view.getByText("Montant dans ce niveau")).toBeTruthy();
  fireEvent.press(view.getByRole("button", { name: "Fermer" }));
  expect(close).toHaveBeenCalledTimes(1);
});

it("passes the displayed token amount into the help dialog", () => {
  const view = render(wrap(<TokenAmount amount={550} />));
  fireEvent.press(view.getByTestId("token-amount-explainer-button"));
  expect(view.getByDisplayValue("550")).toBeTruthy();
  expect(within(view.getByTestId("intensity-stage-sharing")).getByTestId("intensity-click-indicator")).toBeTruthy();
  fireEvent.press(view.getByRole("button", { name: "Close" }));
  expect(view.queryByTestId("intensity-amount")).toBeNull();
});

it("opens an unmarked guide from the contribution screen even when a balance exists", () => {
  const view = render(wrap(<MyEconomicsScreen accountId="account" history={[]} currentTokenBalance={550} />));
  fireEvent.press(view.getByText("Show me how it works"));
  expect(view.getByTestId("token-explainer-dialog")).toBeTruthy();
  expect(view.queryByTestId("intensity-amount")).toBeNull();
  expect(view.queryByTestId("intensity-click-indicator")).toBeNull();
  expect(view.getByText(/Topes express appreciation/)).toBeTruthy();
  expect(view.getByText(/Explore campaigns and contribute/)).toBeTruthy();
});

it.each([550, null])("opens the price setter guide with amount %s", amount => {
  const onChange = jest.fn();
  const view = render(wrap(<PriceSetter label="Price" value={amount} onChange={onChange} />));
  fireEvent.press(view.getByTestId("token-amount-explainer-button"));
  if (amount === null) {
    expect(view.queryByTestId("intensity-amount")).toBeNull();
    expect(view.queryByTestId("intensity-click-indicator")).toBeNull();
  } else {
    expect(view.getByTestId("intensity-amount")).toHaveProp("value", "550");
    fireEvent.press(view.getByTestId("intensity-scale-sharing"));
    expect(onChange).not.toHaveBeenCalled();
  }
  expect(view.getByText(/Explore campaigns and contribute/)).toBeTruthy();
  fireEvent.press(view.getByTestId("token-explainer-backdrop", { includeHiddenElements: true }));
  expect(view.queryByText(/Explore campaigns and contribute/)).toBeNull();
});