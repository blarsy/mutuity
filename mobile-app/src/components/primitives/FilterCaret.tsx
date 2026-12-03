import React from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "react-native-paper";

/** Fixed trailing slot keeps every search-filter caret on the same axis. */
export function FilterCaret({ expanded = false }: { expanded?: boolean }): React.JSX.Element {
  return (
    <View pointerEvents="none" accessible={false} style={styles.slot}>
      <Icon source={expanded ? "chevron-up" : "chevron-right"} size={18} color="#000" />
    </View>
  );
}

const styles = StyleSheet.create({
  slot: {
    width: 48,
    height: 48,
    margin: 6,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center"
  }
});