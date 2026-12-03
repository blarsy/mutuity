import { LinearGradient } from "expo-linear-gradient";
import React, { useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { Icon, Text } from "react-native-paper";

import { designTokens } from "../../theme/tokens";

interface PriceGradientOption {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}

type PriceGradientBarProps = {
  barHeight?: number;
  testID?: string;
} & ({
  options: readonly PriceGradientOption[];
} | {
  percent: number;
  onPercentChanged: (percent: number) => void;
});

function GradientTrack({ height }: { height: number }): React.JSX.Element {
  return (
    <LinearGradient
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 0 }}
      colors={["#fef0e3", "#fef0e3", "#ffb873", "#ffb873", "#ff770c", "#ff770c", "#ff4401", "#ff4401"]}
      locations={[0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1]}
      style={{ width: "100%", height }}
    />
  );
}

export function PriceGradientBar(props: PriceGradientBarProps): React.JSX.Element {
  if ("options" in props) {
    const height = props.barHeight ?? 24;
    return (
      <View testID={props.testID}>
        <View pointerEvents="none" style={styles.track}>
          <GradientTrack height={height} />
        </View>
        <View style={styles.options}>
          {props.options.map((option, index) => (
            <Pressable
              key={index}
              testID={option.testID}
              accessibilityRole="checkbox"
              accessibilityLabel={option.label}
              accessibilityState={{ checked: option.selected }}
              onPress={option.onPress}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}
            >
              <View style={[styles.zone, { height }, option.selected && styles.selectedZone]} />
              <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.optionLabel}>
                <Icon
                  source={option.selected ? "checkbox-marked" : "checkbox-blank-outline"}
                  size={24}
                  color={designTokens.colors.primary}
                />
                <Text variant="bodySmall" style={styles.label}>{option.label}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  return <PriceGradientSlider {...props} />;
}

function PriceGradientSlider({
  percent,
  barHeight = 20,
  testID,
  onPercentChanged
}: { percent: number; barHeight?: number; testID?: string; onPercentChanged: (percent: number) => void }): React.JSX.Element {
  const widthRef = useRef(1);
  const lastPercentRef = useRef<number | null>(null);
  const [barWidth, setBarWidth] = useState(1);
  const displayPercent = Math.max(0, Math.min(percent, 100));
  const markerWidth = 30;
  const markerTop = Math.max(0, barHeight - 8);
  const markerDeltaToCenter = ((markerWidth / 4) / barWidth) * 100;
  const markerLeft = useMemo(
    () =>
      Math.max(
        Math.min(displayPercent - markerDeltaToCenter, 100 - markerDeltaToCenter * 2),
        markerDeltaToCenter
      ),
    [displayPercent, markerDeltaToCenter]
  );

  const handleLayout = (event: {
    nativeEvent: { layout: { width: number } };
  }): void => {
    const nextWidth = Math.max(1, event.nativeEvent.layout.width);
    if (widthRef.current !== nextWidth) {
      widthRef.current = nextWidth;
      setBarWidth(nextWidth);
    }
  };

  const handlePressIn = (event: GestureResponderEvent): void => {
    const x = event.nativeEvent.locationX;
    const width = widthRef.current;
    let nextPercent = (x / width) * 100;

    if (nextPercent < 0) {
      nextPercent = 0;
    }

    if (nextPercent > 100) {
      nextPercent = 100;
    }

    const normalizedPercent = Number(nextPercent.toFixed(2));
    if (lastPercentRef.current === normalizedPercent) {
      return;
    }

    lastPercentRef.current = normalizedPercent;
    onPercentChanged(normalizedPercent);
  };

  return (
    <Pressable
      testID={testID}
      onLayout={handleLayout}
      onPressIn={handlePressIn}
      style={{ width: "100%", borderWidth: 1, borderColor: designTokens.colors.primary }}
    >
      <GradientTrack height={barHeight} />

      <View
        style={{
          position: "absolute",
          width: "100%",
          left: `${markerLeft}%`,
          top: markerTop,
          transform: [{ translateX: -8 }]
        }}
      >
        <Icon source="chevron-up" size={markerWidth} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { position: "absolute", top: 0, left: 0, right: 0 },
  options: { flexDirection: "row", alignItems: "stretch" },
  option: { flex: 1, minWidth: 0, minHeight: 48 },
  zone: { borderWidth: 2, borderColor: "transparent" },
  selectedZone: { borderColor: designTokens.colors.primary },
  optionLabel: { alignItems: "center", gap: 4, paddingHorizontal: 2, paddingVertical: 8 },
  label: { textAlign: "center" },
  pressed: { opacity: 0.7 }
});
