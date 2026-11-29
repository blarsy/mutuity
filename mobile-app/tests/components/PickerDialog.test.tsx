import React, { useState } from "react";
import { fireEvent, render } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { Dialog, PaperProvider } from "react-native-paper";
import * as SafeArea from "react-native-safe-area-context";

import { PickerDialog } from "../../src/components/primitives/PickerDialog";

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn()
}));

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context/jest/mock").default,
  useSafeAreaInsets: jest.fn()
}));

describe("PickerDialog viewport bounds", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    { height: 800, top: 0, bottom: 0 },
    { height: 390, top: 0, bottom: 21 },
    { height: 844, top: 47, bottom: 34 }
  ])("caps the entire dialog for a $height-point window", ({ height, top, bottom }) => {
    jest.mocked(ReactNative.useWindowDimensions).mockReturnValue({
      width: 390,
      height,
      scale: 1,
      fontScale: 1
    });
    jest.mocked(SafeArea.useSafeAreaInsets).mockReturnValue({ top, bottom, left: 0, right: 0 });
    const onChange = jest.fn();
    const items = Array.from({ length: 100 }, (_, index) => ({
      value: String(index),
      label: `Campaign ${index}`
    }));
    const screen = render(
      <PaperProvider>
        <PickerDialog
          visible
          title="Campaigns"
          items={items}
          selectedValues={[]}
          onChange={onChange}
          onDismiss={jest.fn()}
          testID="campaign-picker"
        />
      </PaperProvider>
    );

    expect(ReactNative.StyleSheet.flatten(screen.UNSAFE_getByType(Dialog).props.style)).toMatchObject({
      maxHeight: height - top - bottom - 32,
      marginHorizontal: 16,
      marginVertical: 16
    });
    expect(ReactNative.StyleSheet.flatten(screen.UNSAFE_getByType(Dialog.Content).props.style)).toMatchObject({
      flexShrink: 1,
      minHeight: 0
    });
    expect(screen.UNSAFE_getByType(ReactNative.ScrollView)).toBeTruthy();

    fireEvent.press(screen.getByText("Campaign 99"));
    expect(onChange).toHaveBeenCalledWith(["99"]);
  });
});

describe("PickerDialog selection", () => {
  const items = [
    { value: "one", label: "One" },
    { value: "two", label: "Two" },
    { value: "disabled", label: "Disabled", disabled: true },
    { value: "action", label: "Action", actionIcon: "eye", actionAccessibilityLabel: "View action" }
  ];

  it("immediately applies multiple toggles, stays open, and keeps them after closing and reopening", () => {
    const onChange = jest.fn();
    const onDismiss = jest.fn();
    function Picker() {
      const [selected, setSelected] = useState<string[]>([]);
      const [visible, setVisible] = useState(true);
      return <PaperProvider>
        <ReactNative.Pressable accessibilityRole="button" accessibilityLabel="Open" onPress={() => setVisible(true)} />
        <PickerDialog visible={visible} title="Options" items={items} selectedValues={selected}
          onChange={(values) => { onChange(values); setSelected(values); }}
          onDismiss={() => { onDismiss(); setVisible(false); }} testID="picker" />
      </PaperProvider>;
    }
    const screen = render(<Picker />);
    fireEvent.press(screen.getByText("One"));
    expect(onChange).toHaveBeenLastCalledWith(["one"]);
    expect(screen.getByRole("checkbox", { name: "One" }).props.accessibilityState.checked).toBe(true);
    fireEvent.press(screen.getByText("Two"));
    expect(onChange).toHaveBeenLastCalledWith(["one", "two"]);
    fireEvent.press(screen.getByText("One"));
    expect(onChange).toHaveBeenLastCalledWith(["two"]);
    fireEvent.press(screen.getByText("Disabled"));
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("picker")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Close" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("checkbox", { name: "Two" }).props.accessibilityState.checked).toBe(true);
    fireEvent.press(screen.getByTestId("picker-backdrop"));
    expect(onDismiss).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it("immediately replaces a single selection and reflects external changes", () => {
    const onChange = jest.fn();
    const picker = (selectedValues: string[]) => <PaperProvider><PickerDialog visible title="Options" items={items}
      selectedValues={selectedValues} onChange={onChange} onDismiss={jest.fn()} multiple={false} /></PaperProvider>;
    const screen = render(picker(["one"]));
    fireEvent.press(screen.getByText("Two"));
    expect(onChange).toHaveBeenCalledWith(["two"]);
    expect(screen.getByText("Two")).toBeTruthy();
    screen.rerender(picker(["two"]));
    expect(screen.getByRole("radio", { name: "Two" }).props.accessibilityState.checked).toBe(true);
    screen.rerender(picker(["one"]));
    expect(screen.getByRole("radio", { name: "One" }).props.accessibilityState.checked).toBe(true);
  });

  it("runs item actions without changing the selection", () => {
    const onChange = jest.fn();
    const onItemAction = jest.fn();
    const screen = render(<PaperProvider><PickerDialog visible title="Options" items={items} selectedValues={[]}
      onChange={onChange} onDismiss={jest.fn()} onItemAction={onItemAction} /></PaperProvider>);
    fireEvent.press(screen.getByLabelText("View action"), { stopPropagation: jest.fn() });
    expect(onItemAction).toHaveBeenCalledWith(items[3]);
    expect(onChange).not.toHaveBeenCalled();
  });
});