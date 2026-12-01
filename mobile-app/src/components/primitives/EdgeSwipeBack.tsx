import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { BackHandler, Platform, StyleSheet, View } from "react-native";
import { NavigationContext } from "@react-navigation/native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";

const EDGE_WIDTH = 32;
const ACTIVATION_DISTANCE = 12;
const BACK_DISTANCE = 72;
const MAX_VERTICAL_DISTANCE = 48;

interface EdgeSwipeBackProps extends PropsWithChildren {
  onBack?: (() => void) | undefined;
  enabled?: boolean;
}

const OverlayContext = createContext<((visible: boolean) => () => void) | null>(null);
const FallbackNavigationContext = createContext<React.ContextType<typeof NavigationContext>>(undefined);

/** Prevent a parent screen from navigating while one of its dialogs is open. */
export function useBackGestureOverlay(visible: boolean): void {
  const register = useContext(OverlayContext);
  useEffect(() => register?.(visible), [register, visible]);
}

/** An edge gesture for child screens that still use callback-based navigation. */
export function EdgeSwipeBack({ children, onBack, enabled = true }: EdgeSwipeBackProps): React.JSX.Element {
  const [overlayCount, setOverlayCount] = useState(0);
  const registerOverlay = useCallback((visible: boolean) => {
    if (!visible) return () => undefined;
    setOverlayCount(count => count + 1);
    return () => setOverlayCount(count => count - 1);
  }, []);
  const canGoBack = enabled && overlayCount === 0 && Boolean(onBack);
  const navigation = useContext(NavigationContext ?? FallbackNavigationContext);
  const backRef = useRef({ canGoBack, onBack });
  backRef.current = { canGoBack, onBack };

  useEffect(() => {
    if (Platform.OS !== "android" || !canGoBack) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (navigation && !navigation.isFocused()) return false;
      if (!backRef.current.canGoBack || !backRef.current.onBack) return false;
      backRef.current.onBack();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack, navigation]);

  const gesture = useMemo(() => Gesture.Pan()
    .withTestId("edge-swipe-back")
    .enabled(canGoBack)
    .hitSlop({ left: 0, width: EDGE_WIDTH })
    .maxPointers(1)
    .activeOffsetX(ACTIVATION_DISTANCE)
    .failOffsetX(-ACTIVATION_DISTANCE)
    .failOffsetY([-ACTIVATION_DISTANCE, ACTIVATION_DISTANCE])
    .shouldCancelWhenOutside(false)
    .runOnJS(true)
    .onEnd((event, success) => {
      if (success && backRef.current.canGoBack && event.translationX >= BACK_DISTANCE && Math.abs(event.translationY) <= MAX_VERTICAL_DISTANCE) {
        backRef.current.onBack?.();
      }
    }), [canGoBack]);

  // Each instance provides a root, including when rendered in a native Modal.
  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={gesture}>
        <View style={styles.root}><OverlayContext.Provider value={registerOverlay}>{children}</OverlayContext.Provider></View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 }
});