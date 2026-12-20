import React from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Modal, Portal, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import CrossIcon from "../../assets/img/CROSS.svg";
import { designTokens } from "../../theme/tokens";
import { VerticalIntensityPicker } from "../VerticalIntensityPicker";
import { useBackGestureOverlay } from "../primitives/EdgeSwipeBack";

export interface TokenExplainerDialogProps {
  visible: boolean;
  onClose: () => void;
  amount?: number | undefined;
  testID?: string | undefined;
}

export function TokenExplainerDialog({ visible, onClose, amount, testID }: TokenExplainerDialogProps): React.JSX.Element | null {
  const { t } = useTranslation("us1");
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  useBackGestureOverlay(visible);

  if (!visible) return null;

  return (
    <Portal>
      <Modal visible={visible} onDismiss={onClose} contentContainerStyle={styles.modalContent}>
        <View style={styles.screen} pointerEvents="box-none">
          <Pressable accessibilityElementsHidden importantForAccessibility="no" onPress={onClose} style={StyleSheet.absoluteFill} testID="token-explainer-backdrop" />
          <View pointerEvents="box-none" style={[styles.placement, { paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
            <View testID={testID} accessibilityViewIsModal style={[styles.dialog, { maxHeight: Math.max(0, height - insets.top - insets.bottom - 32) }]}>
              <View style={styles.titleRow}>
                <Text accessibilityRole="header" variant="titleLarge" style={styles.title}>{t("topesGuide.title")}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t("topesGuide.closeButton")} onPress={onClose} style={styles.close}>
                  <CrossIcon width={24} height={24} fill={designTokens.colors.primary} />
                </Pressable>
              </View>
              <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
                <Text variant="bodyMedium">{t("topesGuide.introduction")}</Text>
                <Text variant="bodySmall">{t("topesGuide.examplesDisclaimer")}</Text>
                <VerticalIntensityPicker readOnly amount={amount} />
                <Text variant="bodyMedium">{t("topesGuide.campaignInvitation")}</Text>
              </ScrollView>
            </View>
          </View>
        </View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modalContent: { height: "100%", backgroundColor: "transparent", elevation: 0 },
  screen: { flex: 1 },
  placement: { flex: 1, justifyContent: "center", paddingVertical: 16 },
  dialog: { backgroundColor: designTokens.colors.primaryContainer, borderRadius: 7 },
  titleRow: { alignItems: "center", justifyContent: "center", minHeight: 48, paddingHorizontal: 48 },
  title: { width: "100%", textAlign: "center" },
  close: { position: "absolute", top: 0, right: 0, width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  scroll: { flexShrink: 1 },
  content: { paddingHorizontal: 12, paddingBottom: 16, gap: 12 }
});
