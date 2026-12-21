import React, { type ReactNode } from "react";
import { Pressable, type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from "react-native";
import { Dialog, Portal, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import CrossIcon from "../../assets/img/CROSS.svg";
import { designTokens } from "../../theme/tokens";
import { useBackGestureOverlay } from "./EdgeSwipeBack";

const DIALOG_MARGIN = 16;

export interface ThemedDialogProps {
  visible: boolean;
  title?: string;
  content: ReactNode;
  actions?: ReactNode[];
  testID?: string | undefined;
  onDismiss?: (() => void) | undefined;
  closeLabel?: string | undefined;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  actionZoneStyle?: StyleProp<ViewStyle>;
}

export function ThemedDialog({
  visible,
  title,
  content,
  actions,
  testID,
  onDismiss,
  closeLabel,
  style,
  contentStyle,
  actionZoneStyle
}: ThemedDialogProps): React.JSX.Element | null {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  useBackGestureOverlay(visible);
  const maxHeight = Math.max(0, height - insets.top - insets.bottom - DIALOG_MARGIN * 2);

  if (!visible) {
    return null;
  }

  const dialogProps = onDismiss ? { onDismiss } : {};
  const testIdProps = testID ? { testID } : {};
  const hasCloseButton = Boolean(closeLabel && onDismiss);

  return (
    <Portal>
      <Dialog
        visible={visible}
        style={[styles.dialog, style, { maxHeight }]}
        theme={{ roundness: 1 }}
        {...dialogProps}
        {...testIdProps}
      >
        <View style={[styles.titleRow, hasCloseButton && styles.titleRowWithClose]}>
          {hasCloseButton ? <View style={styles.closeButtonSpacer} /> : null}
          <Text variant="titleLarge" style={[styles.titleText, hasCloseButton && styles.titleTextWithClose]} numberOfLines={hasCloseButton ? undefined : 1}>
            {title ?? ""}
          </Text>
          {closeLabel && onDismiss ? (
            <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onDismiss} style={styles.closeButton}>
              <CrossIcon width={24} height={24} fill={designTokens.colors.primary} />
            </Pressable>
          ) : null}
        </View>

        <Dialog.Content style={[styles.contentZone, contentStyle]}>{content}</Dialog.Content>

        {actions ? <Dialog.Actions style={[styles.actionZone, actionZoneStyle]}>{actions}</Dialog.Actions> : null}
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  dialog: {
    backgroundColor: designTokens.colors.primaryContainer,
    borderWidth: 0,
    borderColor: "transparent",
    elevation: 0,
    shadowColor: "transparent",
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    marginHorizontal: DIALOG_MARGIN,
    marginVertical: DIALOG_MARGIN
  },
  titleRow: {
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 4,
    paddingBottom: 0
  },
  titleText: {
    width: "100%",
    textAlign: "center"
  },
  titleRowWithClose: {
    flexDirection: "row",
    alignItems: "flex-start",
    minHeight: 48,
    paddingHorizontal: 0,
    paddingTop: 0
  },
  titleTextWithClose: {
    flex: 1,
    minWidth: 0,
    width: "auto",
    paddingVertical: 8
  },
  closeButtonSpacer: {
    width: 48,
    flexShrink: 0
  },
  closeButton: {
    width: 48,
    height: 48,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center"
  },
  contentZone: {
    flexShrink: 1,
    minHeight: 0,
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 0
  },
  actionZone: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingBottom: 12,
    paddingTop: 4
  }
});