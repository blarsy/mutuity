import React, { useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { HelperText, Icon, Text, TextInput, useTheme } from "react-native-paper";
import { useTranslation } from "react-i18next";
import Svg, { Line, Polygon, type SvgProps } from "react-native-svg";

import Socks from "../assets/img/intensities/socks.svg";
import Utensils from "../assets/img/intensities/utensils.svg";
import Beer from "../assets/img/intensities/beer.svg";
import Shirt from "../assets/img/intensities/shirt.svg";
import Mug from "../assets/img/intensities/mug.svg";
import Wine from "../assets/img/intensities/bottle-wine.svg";
import DressShirt from "../assets/img/intensities/dressshirt.svg";
import CookingPot from "../assets/img/intensities/cooking-pot.svg";
import Liquor from "../assets/img/intensities/bottle-liquor.svg";
import Jacket from "../assets/img/intensities/jacket.svg";
import Microwave from "../assets/img/intensities/microwave.svg";
import Clock from "../assets/img/intensities/clock.svg";

export type IntensityZone = "leg_up" | "sharing" | "commitment" | "rare_contribution";

// Illustrations only, not valuation guidance.
const STAGES: Array<{ zone: IntensityZone; color: string; icons: Array<React.ComponentType<SvgProps> | string> }> = [
  { zone: "leg_up", color: "#fef0e3", icons: ["coffee", Socks, Utensils] },
  { zone: "sharing", color: "#ffb873", icons: [Beer, Shirt, Mug] },
  { zone: "commitment", color: "#ff770c", icons: [Wine, DressShirt, CookingPot] },
  { zone: "rare_contribution", color: "#ff4401", icons: [Liquor, Jacket, Microwave] }
];

const TOKEN_RANGES: Record<IntensityZone, readonly [number, number]> = {
  leg_up: [1, 99],
  sharing: [100, 999],
  commitment: [1000, 4999],
  rare_contribution: [5000, 20000]
};

export function getIntensityZoneForAmount(amount: number): IntensityZone {
  if (amount < 100) return "leg_up";
  if (amount < 1000) return "sharing";
  if (amount < 5000) return "commitment";
  return "rare_contribution";
}

export function getAmountForIntensityPosition(zone: IntensityZone, position: number): number {
  const [minimum, maximum] = TOKEN_RANGES[zone];
  return Math.round(minimum + Math.min(1, Math.max(0, position)) * (maximum - minimum));
}

export function getIntensityPositionForAmount(zone: IntensityZone, amount: number): number {
  const [minimum, maximum] = TOKEN_RANGES[zone];
  return Math.min(1, Math.max(0, (amount - minimum) / (maximum - minimum)));
}

export function getIntensityRangeLabel(zone: IntensityZone): string {
  const [minimum, maximum] = TOKEN_RANGES[zone];
  return `${minimum}–${maximum}`;
}

export interface VerticalIntensityPickerProps {
  readOnly?: false;
  value: IntensityZone;
  amount: number | string;
  amountLabel: string;
  onChange: (zone: IntensityZone, position: number) => void;
  onAmountChange: (amount: number | string) => void;
  error?: boolean;
  helperText?: string;
  onBlur?: () => void;
}

export interface ReadOnlyVerticalIntensityPickerProps {
  readOnly: true;
  amount?: number | undefined;
  amountLabel?: string | undefined;
}

function IntensityStage({ zone, color, index, selected, position, amount, onSelect, readOnly }: {
  zone: IntensityZone;
  color: string;
  index: number;
  selected: boolean;
  position: number | null;
  amount: number | "";
  onSelect: (zone: IntensityZone, position: number) => void;
  readOnly: boolean;
}): React.JSX.Element {
  const { t } = useTranslation("us2");
  const theme = useTheme();
  const [height, setHeight] = useState(80);
  const [minimum, maximum] = TOKEN_RANGES[zone];
  const topWidth = 10 + index * 10;
  const bottomWidth = topWidth + 10;
  const markerY = (position ?? 0) * height;
  const markerWidth = topWidth + (bottomWidth - topWidth) * (position ?? 0);

  const handlePress = (event: GestureResponderEvent): void => {
    const y = event?.nativeEvent?.locationY;
    onSelect(zone, typeof y === "number" && Number.isFinite(y) ? Math.min(1, Math.max(0, y / height)) : 0.5);
  };

  const drawing = (
    <Svg pointerEvents="none" width={64} height={height + 20} viewBox={`-8 -10 64 ${height + 20}`} style={styles.scaleDrawing}>
      <Polygon points={`0,0 ${topWidth},0 ${bottomWidth},${height} 0,${height}`} fill={color} stroke={theme.colors.onSurface} strokeWidth={1} />
      {position !== null && (
        <React.Fragment>
          <Line testID="intensity-click-indicator" x1={8} y1={markerY} x2={markerWidth} y2={markerY} stroke="#fff" strokeWidth={8} />
          <Line x1={8} y1={markerY} x2={markerWidth} y2={markerY} stroke="#000" strokeWidth={4} />
          <Polygon points={`-5,${markerY - 10} 13,${markerY} -5,${markerY + 10}`} fill="#fff" />
          <Polygon testID="intensity-click-arrowhead" points={`-4,${markerY - 6} 8,${markerY} -4,${markerY + 6}`} fill="#000" />
        </React.Fragment>
      )}
    </Svg>
  );
  const onLayout = ({ nativeEvent: { layout } }: import("react-native").LayoutChangeEvent): void => {
    if (layout.height > 0) setHeight(layout.height);
  };

  if (readOnly) {
    return <View testID={`intensity-scale-${zone}`} accessible={false} onLayout={onLayout} style={styles.scale}>{drawing}</View>;
  }

  return (
    <Pressable
      testID={`intensity-scale-${zone}`}
      accessibilityRole="adjustable"
      accessibilityLabel={t("intensity.scaleTapLabel", { level: t(`intensity.${zone}`), min: minimum, max: maximum })}
      accessibilityState={{ selected }}
      accessibilityValue={{ min: minimum, max: maximum, now: selected && typeof amount === "number" ? Math.min(maximum, Math.max(minimum, amount)) : getAmountForIntensityPosition(zone, 0.5) }}
      accessibilityActions={[{ name: "activate" }, { name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === "activate") onSelect(zone, 0.5);
        else if (actionName === "increment" || actionName === "decrement") {
          onSelect(zone, Math.min(1, Math.max(0, (position ?? 0.5) + (actionName === "increment" ? 0.1 : -0.1))));
        }
      }}
      onLayout={onLayout}
      onPress={handlePress}
      style={({ pressed }) => [styles.scale, pressed && { opacity: 0.75 }]}
    >
      {drawing}
    </Pressable>
  );
}

/** Editable amount picker or a non-interactive illustration of an optional amount. */
export function VerticalIntensityPicker(props: VerticalIntensityPickerProps | ReadOnlyVerticalIntensityPickerProps): React.JSX.Element {
  const { t } = useTranslation("us2");
  const theme = useTheme();
  const readOnly = props.readOnly === true;
  const amountText = props.amount === undefined ? "" : String(props.amount);
  const parsedAmount = amountText === "" ? NaN : Number(amountText);
  const amount = Number.isFinite(parsedAmount) ? parsedAmount : "";
  const value = readOnly ? (amount === "" ? null : getIntensityZoneForAmount(amount)) : props.value;
  const position = value !== null && amount !== "" ? getIntensityPositionForAmount(value, amount) : null;

  const select = (zone: IntensityZone, nextPosition: number): void => {
    if (props.readOnly) return;
    props.onChange(zone, nextPosition);
    props.onAmountChange(getAmountForIntensityPosition(zone, nextPosition));
  };

  const handleAmountChange = (raw: string): void => {
    if (props.readOnly) return;
    props.onAmountChange(raw);
    if (!/^\d+$/.test(raw)) return;
    const nextAmount = Number(raw);
    if (!Number.isFinite(nextAmount)) return;
    if (nextAmount > 0) {
      const zone = getIntensityZoneForAmount(nextAmount);
      props.onChange(zone, getIntensityPositionForAmount(zone, nextAmount));
    }
  };

  return (
    <View style={styles.container}>
      {(!readOnly || amount !== "") && <View>
        <TextInput
          testID="intensity-amount"
          mode="outlined"
          label={props.amountLabel ?? t("needTokenAmountLabel")}
          accessibilityLabel={props.amountLabel ?? t("needTokenAmountLabel")}
          keyboardType="number-pad"
          value={amountText}
          editable={!readOnly}
          {...(!props.readOnly ? { onChangeText: handleAmountChange, ...(props.onBlur ? { onBlur: props.onBlur } : {}) } : {})}
          error={!props.readOnly && (props.error ?? false)}
          dense
          style={styles.amount}
        />
        {!props.readOnly && <HelperText type={props.error ? "error" : "info"} accessibilityLiveRegion="polite">
          {props.error && props.helperText ? props.helperText : t("intensity.rangeHint", { range: getIntensityRangeLabel(props.value) })}
        </HelperText>}
        {readOnly && amount !== "" && (amount < 1 || amount > 20000) && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t(amount < 1 ? "intensity.belowScale" : "intensity.aboveScale")}
          </Text>
        )}
      </View>}
      {!readOnly && <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{t("intensity.pickerInstructions")}</Text>}
      <View accessibilityLabel={t(readOnly ? "intensity.scaleLabel" : "intensity.pickerLabel")}>
        {STAGES.map(({ zone, color, icons }, index) => {
          const selected = value === zone;
          return (
            <View key={zone} testID={`intensity-stage-${zone}`} style={[styles.row, selected && { backgroundColor: theme.colors.surfaceVariant }]}>
              <Text variant="labelSmall" style={[styles.minimum, { color: theme.colors.onSurfaceVariant }]}>{TOKEN_RANGES[zone][0]}</Text>
              <IntensityStage zone={zone} color={color} index={index} selected={selected} position={selected ? position : null} amount={amount} onSelect={select} readOnly={readOnly} />
              <View style={styles.details}>
                <Text variant="bodyMedium" style={{ fontWeight: selected ? "700" : "500" }}>{t(`intensity.${zone}`)}</Text>
                {readOnly && selected && <Text variant="bodySmall">{t("intensity.selectedLevel")}</Text>}
                <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.icons}>
                  {icons.map((Asset, iconIndex) => typeof Asset === "string"
                    ? <Icon key={iconIndex} source={Asset} size={20} color={theme.colors.onSurface} />
                    : <Asset key={iconIndex} width={20} height={20} color={theme.colors.onSurface} />)}
                </View>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{t(`intensity.examples.${zone}`)}</Text>
                <View style={styles.duration}>
                  <Clock accessible={false} width={16} height={16} color={theme.colors.onSurface} />
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{t(`intensity.duration.${zone}`)}</Text>
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: "100%", gap: 12 },
  amount: { fontSize: 22, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "stretch", minHeight: 100, borderRadius: 4 },
  minimum: { width: 42, textAlign: "right", paddingRight: 6, paddingTop: 4, fontWeight: "700" },
  scale: { width: 64, minHeight: 80 },
  scaleDrawing: { position: "absolute", top: -10, left: 0 },
  details: { flex: 1, minWidth: 0, paddingHorizontal: 8, paddingVertical: 8, gap: 5 },
  icons: { flexDirection: "row", alignItems: "center", gap: 16 },
  duration: { flexDirection: "row", alignItems: "center", gap: 5 }
});