import React, { createContext, useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import { PrimaryButton, ThemedDialog } from "./primitives";

export type ListingAuthDestination = { kind: "resource" | "need"; id: string };
export type ListingAuthScreen = "login" | "register";

export const ListingAuthContext = createContext<
  ((screen: ListingAuthScreen, destination: ListingAuthDestination) => void) | null
>(null);

export function ListingAuthPrompt({ visible, destination, onDismiss }: {
  visible: boolean;
  destination: ListingAuthDestination;
  onDismiss: () => void;
}): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);
  const requestAuth = useContext(ListingAuthContext);
  const openAuth = (screen: ListingAuthScreen): void => {
    onDismiss();
    requestAuth?.(screen, destination);
  };

  return (
    <ThemedDialog
      visible={visible}
      title={t("restrictedSurfaceTitle", { ns: "us1" })}
      closeLabel={t("closeLabel", { ns: "common", defaultValue: "Close" })}
      onDismiss={onDismiss}
      testID="listing-auth-prompt"
      content={(
        <View style={styles.buttons}>
          <PrimaryButton label={t("signIn", { ns: "us1", defaultValue: "Sign in" })} onPress={() => openAuth("login")} />
          <PrimaryButton label={t("createAccount", { ns: "us1", defaultValue: "Create account" })} onPress={() => openAuth("register")} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({ buttons: { gap: 12 } });