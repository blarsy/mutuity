import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Slider from "@react-native-community/slider";
import { Checkbox, Icon, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";

import { designTokens } from "../../theme/tokens";
import { ProximityLocationEditor, type ProximityLocationValue } from "./ProximityLocationEditor";

export interface ProximitySelectorProps {
  value: ProximityLocationValue | null;
  onChange: (value: ProximityLocationValue | null) => void;
  distanceKm: number;
  onDistanceChange: (distanceKm: number) => void;
  maxDistanceKm: number;
  excludeUnlocated: boolean;
  onExcludeUnlocatedChange: (exclude: boolean) => void;
  excludeUnlocatedLabel: string;
}

export function ProximitySelector({
  value, onChange, distanceKm, onDistanceChange, maxDistanceKm,
  excludeUnlocated, onExcludeUnlocatedChange, excludeUnlocatedLabel
}: ProximitySelectorProps): React.JSX.Element {
  const { t } = useTranslation();
  const [draftDistance, setDraftDistance] = useState(distanceKm);
  const [draftExcludeUnlocated, setDraftExcludeUnlocated] = useState(excludeUnlocated);
  const title = t("proximityTitle", { defaultValue: "Proximity" });
  const summary = value
    ? t("proximitySummary", {
        defaultValue: "{{distance}} km around {{address}}",
        distance: Math.round(distanceKm),
        address: value.label
      })
    : t("proximityNoReference", { defaultValue: "Everywhere · choose a reference address" });

  return (
    <ProximityLocationEditor
      value={value}
      onChange={onChange}
      onConfirm={() => {
        onDistanceChange(draftDistance);
        onExcludeUnlocatedChange(draftExcludeUnlocated);
      }}
      dialogTitle={title}
      renderTrigger={(openEditor) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={summary}
          testID="proximity-selector"
          style={styles.trigger}
          onPress={() => {
            setDraftDistance(distanceKm);
            setDraftExcludeUnlocated(excludeUnlocated);
            openEditor();
          }}
        >
          <View style={styles.summary}>
            <Text variant="titleSmall">{title}</Text>
            <Text variant="bodyMedium">{summary}</Text>
          </View>
          <Icon source="chevron-right" size={24} color={designTokens.colors.primary} />
        </Pressable>
      )}
      dialogHeader={
        <View style={{ paddingTop: designTokens.spacing.md }}>
          <Slider
            accessibilityLabel={t("searchRadiusLabel", { defaultValue: "Search radius" })}
            testID="proximity-distance-slider"
            minimumValue={1}
            maximumValue={maxDistanceKm}
            step={5}
            value={draftDistance}
            minimumTrackTintColor={designTokens.colors.primary}
            maximumTrackTintColor={designTokens.colors.primary}
            thumbTintColor={designTokens.colors.primary}
            style={styles.slider}
            onValueChange={(distance) => setDraftDistance(Math.round(distance))}
          />
          <Text variant="bodySmall" style={styles.distanceLabel}>
            {t("maxDistanceLabel", { defaultValue: "{{distance}} km max", distance: Math.round(draftDistance) })}
          </Text>
        </View>
      }
      dialogFooter={
        <Checkbox.Item
          label={excludeUnlocatedLabel}
          status={draftExcludeUnlocated ? "checked" : "unchecked"}
          onPress={() => setDraftExcludeUnlocated((previous) => !previous)}
          style={styles.checkbox}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: designTokens.spacing.sm,
    paddingVertical: designTokens.spacing.sm
  },
  summary: { flex: 1, gap: designTokens.spacing.xs },
  distanceLabel: { textAlign: "center" },
  slider: { width: "80%", alignSelf: "center", paddingVertical: 20 },
  checkbox: { paddingHorizontal: 0 }
});