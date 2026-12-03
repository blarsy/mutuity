import React from "react";
import { fireEvent, render } from "@testing-library/react-native";

import { PriceGradientBar } from "../../src/components/primitives/PriceGradientBar";

describe("PriceGradientBar", () => {
  it("exposes independently selected zones as accessible checkboxes", () => {
    const onPress = jest.fn();
    const options = ["Leg up", "Sharing", "Commitment", "Rare contribution"].map((label, index) => ({
      label, selected: index === 0 || index === 2, onPress
    }));
    const view = render(<PriceGradientBar options={options} />);
    expect(view.getAllByRole("checkbox")).toHaveLength(4);
    expect(view.getByRole("checkbox", { name: "Leg up" })).toHaveAccessibilityState({ checked: true });
    expect(view.getByRole("checkbox", { name: "Sharing" })).toHaveAccessibilityState({ checked: false });
    expect(view.getByRole("checkbox", { name: "Commitment" })).toHaveAccessibilityState({ checked: true });
    fireEvent.press(view.getByRole("checkbox", { name: "Sharing" }));
    fireEvent.press(view.getByRole("checkbox", { name: "Sharing" }));
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it("does not change the value on layout and responds to user interaction", () => {
    const onPercentChanged = jest.fn();

    const { getByTestId } = render(
      <PriceGradientBar
        testID="price-gradient-bar"
        percent={50}
        onPercentChanged={onPercentChanged}
      />
    );

    fireEvent(getByTestId("price-gradient-bar"), "layout", {
      nativeEvent: { layout: { width: 200 } }
    });

    expect(onPercentChanged).not.toHaveBeenCalled();

    fireEvent(getByTestId("price-gradient-bar"), "layout", {
      nativeEvent: { layout: { width: 200 } }
    });

    expect(onPercentChanged).not.toHaveBeenCalled();

    fireEvent(getByTestId("price-gradient-bar"), "pressIn", {
      nativeEvent: { locationX: 100 }
    });

    expect(onPercentChanged).toHaveBeenCalledTimes(1);
    expect(onPercentChanged).toHaveBeenCalledWith(50);
  });
});
