import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "react-native-paper";
import { useTranslation } from "react-i18next";

import CampaignIcon from "../assets/img/campaign.svg";
import { fetchListingCampaign, type ListingCampaign } from "../services/graphql/listingCampaign";
import { appFontFamilies } from "../theme/fonts";
import { designTokens } from "../theme/tokens";

export function ListingCampaignBadge({ kind, listingId, onOpenCampaign, campaign: injectedCampaign }: {
  kind: "need" | "resource";
  listingId: string;
  onOpenCampaign: (campaignId: string) => void;
  campaign?: ListingCampaign | null;
}): React.JSX.Element | null {
  const { t } = useTranslation("common");
  const [result, setResult] = useState<{ kind: "need" | "resource"; listingId: string; campaign: ListingCampaign | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (injectedCampaign !== undefined) return;
    let active = true;
    let request = 0;
    const refresh = (): void => {
      setNow(Date.now());
      const currentRequest = ++request;
      void fetchListingCampaign(kind, listingId).then((campaign) => {
        if (active && currentRequest === request) setResult({ kind, listingId, campaign });
      }).catch(() => {
        if (active && currentRequest === request) setResult({ kind, listingId, campaign: null });
      });
    };
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [kind, listingId, injectedCampaign]);

  const campaign = injectedCampaign !== undefined ? injectedCampaign : result?.kind === kind && result.listingId === listingId ? result.campaign : null;
  if (!campaign || !(Date.parse(campaign.startAt) <= now && now < Date.parse(campaign.endAt))) return null;

  return (
    <Pressable testID="listing-campaign-badge" accessibilityRole="link" onPress={() => onOpenCampaign(campaign.id)} style={styles.badge}>
      <Text style={styles.caption}>{t("listingCampaignBadgeTitle", { defaultValue: "Takes part in campaign" })}</Text>
      <View style={styles.campaignRow}>
        <CampaignIcon width={28} height={28} />
        <Text style={styles.campaignTitle}>{campaign.title}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: { 
    alignSelf: "center", 
    backgroundColor: designTokens.colors.secondary, 
    borderRadius: designTokens.radius.md, 
    padding: designTokens.spacing.md, 
    maxWidth: "100%", 
    position: "absolute", 
    right: 0,
    top: -20,
    transform: [{ rotate: "15deg" }],
    zIndex: 100000 },
  caption: { textAlign: "center", fontFamily: appFontFamilies.general },
  campaignRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: designTokens.spacing.sm },
  campaignTitle: { flexShrink: 1, fontFamily: appFontFamilies.altGeneral }
});