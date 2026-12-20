import React, { useState } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Button, HelperText, Icon, IconButton, Text, useTheme } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { SafeAreaView } from "react-native-safe-area-context";

import { getIntensityZoneForAmount, VerticalIntensityPicker } from "./VerticalIntensityPicker";

export interface IntensityAmountFieldProps {
  amount: number | "";
  amountLabel: string;
  onAmountChange: (amount: number | "") => void;
  allowEmpty?: boolean;
  minimum?: number;
  error?: boolean;
  helperText?: string;
  disabled?: boolean;
}

/** Compact read-only summary; dialog edits are isolated until Apply. */
export function IntensityAmountField({ amount, amountLabel, onAmountChange, allowEmpty = false, minimum = 1, error = false, helperText, disabled = false }: IntensityAmountFieldProps): React.JSX.Element {
  const { t } = useTranslation("us2");
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(String(amount));
  const [attemptedApply, setAttemptedApply] = useState(false);
  const parsedDraft = Number(draft);
  const valid = draft === "" ? allowEmpty : /^\d+$/.test(draft) && Number.isInteger(parsedDraft) && parsedDraft >= minimum && parsedDraft <= 20000;
  const zone = getIntensityZoneForAmount(Number(amount));
  const draftZone = getIntensityZoneForAmount(Number.isFinite(parsedDraft) ? parsedDraft : 0);
  const rangeError = t("intensity.dialogRangeError", { min: minimum, max: 20000 });

  const close = (): void => { Keyboard.dismiss(); setOpen(false); };
  const show = (): void => { Keyboard.dismiss(); setDraft(String(amount)); setAttemptedApply(false); setOpen(true); };

  return (
    <View>
      <View style={styles.fieldRow}>
      <Pressable
        testID="intensity-amount-field"
        accessibilityRole="button"
        accessibilityLabel={amountLabel}
        accessibilityHint={t("intensity.editAmountHint")}
        accessibilityValue={{ text: amount === "" ? t("intensity.setAmount") : t("intensity.amountSummary", { amount }) }}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={show}
        style={({ pressed }) => [styles.field, { borderColor: error ? theme.colors.error : theme.colors.outline, backgroundColor: theme.colors.surface, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }]}
      >
        <View style={styles.summary}>
          <Text variant="titleMedium">{amount === "" ? t("intensity.setAmount") : t("intensity.amountSummary", { amount })}</Text>
          {amount !== "" && amount > 0 ? <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{t(`intensity.${zone}`)}</Text> : null}
        </View>
        <Icon source="pencil-outline" size={22} color={theme.colors.primary} />
      </Pressable>
      <IconButton
        testID="intensity-clear-amount"
        icon="close-circle-outline"
        size={20}
        accessibilityLabel={t("intensity.clearAmount")}
        disabled={disabled || amount === ""}
        onPress={() => onAmountChange("")}
      />
      </View>
      {error && helperText ? <HelperText type="error" accessibilityLiveRegion="polite">{helperText}</HelperText> : null}
      <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
        <SafeAreaView style={styles.backdrop}>
          <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === "ios" ? "padding" : "height"}>
            <View testID="intensity-amount-dialog" accessibilityViewIsModal style={[styles.dialog, { backgroundColor: theme.colors.surface }]}>
              <Text accessibilityRole="header" variant="titleLarge" style={styles.title}>{amountLabel}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
                <VerticalIntensityPicker
                  amountLabel={amountLabel}
                  value={draftZone}
                  amount={draft}
                  onChange={() => undefined}
                  onAmountChange={next => setDraft(String(next))}
                  error={(attemptedApply && !valid) || (draft !== "" && !/^\d+$/.test(draft))}
                  helperText={rangeError}
                />
              </ScrollView>
              <View style={styles.actions}>
                <Button onPress={close}>{t("intensity.cancel")}</Button>
                <Button mode="contained" onPress={() => {
                  setAttemptedApply(true);
                  if (!valid) return;
                  onAmountChange(draft === "" ? "" : parsedDraft);
                  close();
                }}>{t("intensity.apply")}</Button>
              </View>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fieldRow: { flexDirection: "row", alignItems: "center" },
  field: { flex: 1, borderWidth: 1, borderRadius: 8, minHeight: 72, padding: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  summary: { flex: 1, gap: 2 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 16 },
  keyboard: { width: "100%", maxWidth: 480, alignSelf: "center", maxHeight: "100%" },
  dialog: { maxHeight: "100%", borderRadius: 16, overflow: "hidden" },
  title: { padding: 16 },
  content: { paddingHorizontal: 16, paddingBottom: 16 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 8, padding: 16 }
});