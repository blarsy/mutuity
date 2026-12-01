import React from "react";
import { act, render, waitFor } from "@testing-library/react-native";
import { BackHandler, Platform, Text } from "react-native";
import { PaperProvider } from "react-native-paper";
import { NavigationContext } from "@react-navigation/native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

import { EdgeSwipeBack } from "../../src/components/primitives/EdgeSwipeBack";
import { ThemedDialog } from "../../src/components/primitives/ThemedDialog";

function swipe(translationX: number, translationY = 0, endState: typeof State.END | typeof State.CANCELLED = State.END) {
  act(() => {
    fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX, translationY },
      { state: endState, translationX, translationY }
    ]);
  });
}

describe("EdgeSwipeBack", () => {
  it("restricts recognition to the left edge and rejects vertical and reverse gestures", () => {
    const onBack = jest.fn();
    render(<EdgeSwipeBack onBack={onBack}><Text>Detail</Text></EdgeSwipeBack>);
    const gesture = getByGestureTestId("edge-swipe-back");
    expect(gesture.config).toMatchObject({
      hitSlop: { left: 0, width: 32 },
      maxPointers: 1,
      activeOffsetXEnd: 12,
      failOffsetXStart: -12,
      failOffsetYStart: -12,
      failOffsetYEnd: 12
    });

    swipe(71);
    swipe(-100);
    swipe(100, 49);
    swipe(100, 0, State.CANCELLED);
    expect(onBack).not.toHaveBeenCalled();
    swipe(100, 10);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("does not navigate without a callback or while disabled", () => {
    const onBack = jest.fn();
    const screen = render(<EdgeSwipeBack enabled={false} onBack={onBack}><Text>Detail</Text></EdgeSwipeBack>);
    swipe(100);
    expect(onBack).not.toHaveBeenCalled();
    screen.rerender(<EdgeSwipeBack><Text>Detail</Text></EdgeSwipeBack>);
    swipe(100);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("blocks back until every child dialog is closed and re-enables it afterwards", async () => {
    const onBack = jest.fn();
    const tree = (first: boolean, second: boolean) => (
      <PaperProvider>
        <EdgeSwipeBack onBack={onBack}>
          <ThemedDialog visible={first} title="First" content={<Text>First dialog</Text>} />
          <ThemedDialog visible={second} title="Second" content={<Text>Second dialog</Text>} />
        </EdgeSwipeBack>
      </PaperProvider>
    );
    const screen = render(tree(false, false));
    screen.rerender(tree(true, true));
    swipe(100);
    expect(onBack).not.toHaveBeenCalled();
    screen.rerender(tree(false, true));
    swipe(100);
    expect(onBack).not.toHaveBeenCalled();
    screen.rerender(tree(false, false));
    await waitFor(() => expect(getByGestureTestId("edge-swipe-back").config.enabled).toBe(true));
    swipe(100);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("routes Android system back to the same callback only while enabled", () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, "OS", { configurable: true, value: "android" });
    const remove = jest.fn();
    const subscribe = jest.spyOn(BackHandler, "addEventListener").mockReturnValue({ remove });
    const onBack = jest.fn();
    try {
      const screen = render(<EdgeSwipeBack onBack={onBack}><Text>Detail</Text></EdgeSwipeBack>);
      const handler = subscribe.mock.calls[0]![1];
      expect(handler()).toBe(true);
      expect(onBack).toHaveBeenCalledTimes(1);
      const nextBack = jest.fn();
      screen.rerender(<EdgeSwipeBack onBack={nextBack}><Text>Detail</Text></EdgeSwipeBack>);
      expect(subscribe).toHaveBeenCalledTimes(1);
      expect(handler()).toBe(true);
      expect(nextBack).toHaveBeenCalledTimes(1);
      screen.rerender(<EdgeSwipeBack enabled={false} onBack={onBack}><Text>Detail</Text></EdgeSwipeBack>);
      expect(handler()).toBe(false);
      expect(remove).toHaveBeenCalledTimes(1);
      expect(subscribe).toHaveBeenCalledTimes(1);
      screen.unmount();
    } finally {
      subscribe.mockRestore();
      Object.defineProperty(Platform, "OS", { configurable: true, value: os });
    }
  });

  it("does not consume Android back when its navigation tab is unfocused", () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, "OS", { configurable: true, value: "android" });
    const subscribe = jest.spyOn(BackHandler, "addEventListener").mockReturnValue({ remove: jest.fn() });
    const onBack = jest.fn();
    const navigation = { isFocused: jest.fn(() => false) } as unknown as React.ContextType<typeof NavigationContext>;
    try {
      const screen = render(<NavigationContext.Provider value={navigation}><EdgeSwipeBack onBack={onBack}><Text>Detail</Text></EdgeSwipeBack></NavigationContext.Provider>);
      expect(subscribe.mock.calls[0]![1]()).toBe(false);
      expect(onBack).not.toHaveBeenCalled();
      screen.unmount();
    } finally {
      subscribe.mockRestore();
      Object.defineProperty(Platform, "OS", { configurable: true, value: os });
    }
  });
});