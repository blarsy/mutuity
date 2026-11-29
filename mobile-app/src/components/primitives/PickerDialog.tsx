import React, { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Checkbox, Divider, IconButton, RadioButton, Text } from "react-native-paper";

import { useTranslation } from "react-i18next";

import { designTokens } from "../../theme/tokens";
import { ThemedDialog } from "./ThemedDialog";

export interface PickerDialogItem<TValue extends string = string> {
  value: TValue;
  label: string;
  disabled?: boolean;
  actionIcon?: string;
  actionAccessibilityLabel?: string;
}

export interface PickerDialogProps<TValue extends string = string> {
  visible: boolean;
  title: string;
  items: PickerDialogItem<TValue>[];
  selectedValues: TValue[];
  onChange: (selectedValues: TValue[]) => void;
  onDismiss: () => void;
  multiple?: boolean;
  testID?: string | undefined;
  onItemAction?: (item: PickerDialogItem<TValue>) => void;
}

export function PickerDialog<TValue extends string = string>({
  visible,
  title,
  items,
  selectedValues,
  onChange,
  onDismiss,
  multiple = true,
  testID,
  onItemAction
}: PickerDialogProps<TValue>): React.JSX.Element {
  const { t } = useTranslation("common");
  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);

  const toggleValue = (value: TValue): void => {
    if (!multiple) {
      onChange([value]);
      return;
    }

    onChange(selectedSet.has(value) ? selectedValues.filter((current) => current !== value) : [...selectedValues, value]);
  };

  return (
    <ThemedDialog
      visible={visible}
      title={title}
      testID={testID}
      onDismiss={onDismiss}
      closeLabel={t("close", { defaultValue: "Close" })}
      content={
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {items.length === 0 ? (
            <Text variant="bodyMedium" style={styles.emptyMessage}>
              {t("pickerNoDataAvailable", { defaultValue: "No data available at this time" })}
            </Text>
          ) : null}
          {items.map((item, index) => {
            const selected = selectedSet.has(item.value);

            return (
              <View key={item.value}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  accessibilityRole={multiple ? "checkbox" : "radio"}
                  accessibilityState={{ checked: selected, disabled: item.disabled }}
                  disabled={item.disabled}
                  onPress={() => toggleValue(item.value)}
                  style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                >
                  {multiple ? (
                    <Checkbox
                      status={selected ? "checked" : "unchecked"}
                      onPress={() => toggleValue(item.value)}
                      color={designTokens.colors.primary}
                      uncheckedColor={designTokens.colors.primary}
                      disabled={item.disabled ?? false}
                    />
                  ) : (
                    <RadioButton
                      value={item.value}
                      status={selected ? "checked" : "unchecked"}
                      onPress={() => toggleValue(item.value)}
                      color={designTokens.colors.primary}
                      uncheckedColor={designTokens.colors.primary}
                      disabled={item.disabled ?? false}
                    />
                  )}
                  <Text
                    variant="bodyMedium"
                    numberOfLines={1}
                    style={[styles.label, item.disabled && styles.disabledLabel]}
                  >
                    {item.label}
                  </Text>
                  {onItemAction && item.actionIcon ? (
                    <IconButton
                      icon={item.actionIcon}
                      size={20}
                      {...(item.actionAccessibilityLabel
                        ? { accessibilityLabel: item.actionAccessibilityLabel }
                        : {})}
                      onPress={(event) => {
                        event.stopPropagation();
                        onItemAction(item);
                      }}
                    />
                  ) : null}
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      }
    />
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 0
  },
  emptyMessage: {
    textAlign: "center",
    paddingVertical: designTokens.spacing.md
  },
  row: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 4,
    paddingHorizontal: 0
  },
  rowPressed: {
    opacity: 0.75
  },
  label: {
    flex: 1,
    textAlign: "center"
  },
  disabledLabel: {
    opacity: 0.5
  }
});