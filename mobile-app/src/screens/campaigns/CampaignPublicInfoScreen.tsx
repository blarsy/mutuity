import React, { useCallback, useEffect, useState } from "react";
import { AppState, Image, ScrollView, StyleSheet, View } from "react-native";
import { Divider, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";

import TokenSymbolSvg from "../../assets/img/TOKENS.svg";
import { InlineHtml } from "../../components/InlineHtml";
import { NeedSearchCard, ResourceSearchCard } from "../../components/listings/SearchListingCards";
import {
  NavigationBackHeader,
  PrimaryButton,
  ScreenContainer
} from "../../components/primitives";
import { ErrorState } from "../../components/state/ErrorState";
import { LoadingState } from "../../components/state/LoadingState";
import { EdgeSwipeBack } from "../../components/primitives/EdgeSwipeBack";
import { AccountPublicProfileNavigator } from "../../navigation/AccountPublicProfileNavigator";
import { fetchPublicCampaignById, type CampaignItem } from "../../services/graphql/campaigns";
import { fetchCampaignPublicListings, type CampaignPublicListings } from "../../services/graphql/campaignPublicListings";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";
import { NeedDetailScreen } from "../needs/NeedDetailScreen";
import { ResourceDetailScreen } from "../resources/ResourceDetailScreen";

export interface CampaignPublicInfoScreenProps {
  campaignId: string;
  campaign?: CampaignItem | null;
  loading?: boolean;
  errorMessage?: string | null;
  currentAccountId?: string | null;
  onBack?: () => void;
  onRetry?: () => void;
  onLaunchNewResource?: (campaign: CampaignItem) => void;
  onLaunchNewNeed?: (campaign: CampaignItem) => void;
}

function formatDateTime(value: string | null | undefined, locale: string): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export function CampaignPublicInfoScreen({
  campaignId,
  campaign,
  loading = false,
  errorMessage = null,
  currentAccountId = null,
  onBack,
  onRetry,
  onLaunchNewResource,
  onLaunchNewNeed
}: CampaignPublicInfoScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation(["common", "us3"]);
  const [remoteCampaign, setRemoteCampaign] = useState<CampaignItem | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(true);
  const [remoteErrorMessage, setRemoteErrorMessage] = useState<string | null>(null);
  const [listings, setListings] = useState<CampaignPublicListings | null>(null);
  const [listingsError, setListingsError] = useState(false);
  const [listingsAttempt, setListingsAttempt] = useState(0);
  const [selectedListing, setSelectedListing] = useState<{ kind: "resource" | "need"; id: string } | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const hasInjectedCampaign = campaign !== undefined;

  const loadCampaign = useCallback(async (): Promise<void> => {
    if (hasInjectedCampaign) {
      return;
    }

    setRemoteLoading(true);
    setRemoteErrorMessage(null);

    try {
      const nextCampaign = await fetchPublicCampaignById(campaignId);
      setRemoteCampaign(nextCampaign);
    } catch {
      setRemoteErrorMessage(
        t("campaignPublicLoadError", { ns: "us3", defaultValue: "We could not load this campaign." })
      );
    } finally {
      setRemoteLoading(false);
    }
  }, [campaignId, hasInjectedCampaign, t]);

  useEffect(() => {
    void loadCampaign();
  }, [loadCampaign]);

  useEffect(() => {
    let cancelled = false;
    setListings(null);
    setListingsError(false);
    void fetchCampaignPublicListings(campaignId).then((result) => {
      if (!cancelled) setListings(result);
    }).catch(() => {
      if (!cancelled) setListingsError(true);
    });
    return () => { cancelled = true; };
  }, [campaignId, listingsAttempt]);

  const resolvedCampaign = campaign ?? remoteCampaign;
  const resolvedLoading = loading || (!hasInjectedCampaign && remoteLoading);
  const resolvedErrorMessage = errorMessage ?? (!hasInjectedCampaign ? remoteErrorMessage : null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const updateTimeline = () => {
      if (timer) clearTimeout(timer);
      const currentTime = Date.now();
      setNow(currentTime);
      const nextDate = [resolvedCampaign?.startAt, resolvedCampaign?.airdropAt, resolvedCampaign?.endAt]
        .map((value) => value ? Date.parse(value) : NaN)
        .filter((value) => Number.isFinite(value) && value > currentTime)
        .sort((a, b) => a - b)[0];
      if (nextDate !== undefined) {
        timer = setTimeout(updateTimeline, Math.min(nextDate - currentTime, 2_147_483_647));
      }
    };
    updateTimeline();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") updateTimeline();
    });
    return () => {
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [resolvedCampaign?.startAt, resolvedCampaign?.airdropAt, resolvedCampaign?.endAt]);

  if (selectedAccountId) {
    return <AccountPublicProfileNavigator accountId={selectedAccountId} currentAccountId={currentAccountId} onBack={() => setSelectedAccountId(null)} />;
  }
  if (selectedListing?.kind === "resource") {
    return <ResourceDetailScreen resourceId={selectedListing.id} currentAccountId={currentAccountId} onBack={() => setSelectedListing(null)} onOpenCreatorAccount={setSelectedAccountId} />;
  }
  if (selectedListing?.kind === "need") {
    return <NeedDetailScreen needId={selectedListing.id} currentAccountId={currentAccountId} onBack={() => setSelectedListing(null)} onOpenCreatorAccount={setSelectedAccountId} />;
  }

  if (resolvedLoading) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <ScreenContainer testID="campaign-public-screen">
        <NavigationBackHeader onBack={onBack} />
        <LoadingState label={t("loading", { ns: "common", defaultValue: "Loading..." })} />
      </ScreenContainer>
      </EdgeSwipeBack>
    );
  }

  if (resolvedErrorMessage) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <ScreenContainer testID="campaign-public-screen">
        <NavigationBackHeader onBack={onBack} />
        <ErrorState
          message={resolvedErrorMessage}
          onRetry={() => {
            if (onRetry) {
              onRetry();
              return;
            }

            void loadCampaign();
          }}
        />
      </ScreenContainer>
      </EdgeSwipeBack>
    );
  }

  if (!resolvedCampaign) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <ScreenContainer testID="campaign-public-screen">
        <NavigationBackHeader onBack={onBack} />
        <Text accessibilityRole="alert" variant="bodyMedium">
          {t("campaignPublicNotFound", { ns: "us3", defaultValue: "This campaign is not available." })}
        </Text>
      </ScreenContainer>
      </EdgeSwipeBack>
    );
  }

  const rewardsMultiplier = typeof resolvedCampaign.rewardsMultiplier === "number"
    ? resolvedCampaign.rewardsMultiplier
    : 0;
  const airdropAmount = typeof resolvedCampaign.airdropAmount === "number"
    ? resolvedCampaign.airdropAmount
    : 0;
  const locale = i18n.language;

  return (
    <EdgeSwipeBack onBack={onBack}>
    <ScreenContainer testID="campaign-public-screen" style={styles.root}>
      <NavigationBackHeader
        onBack={onBack}
        accessibilityLabel={t("backLabel", { ns: "common", defaultValue: "Back" })}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {resolvedCampaign.imageUrl ? (
          <Image
            source={{ uri: resolvedCampaign.imageUrl }}
            accessibilityLabel={resolvedCampaign.title}
            style={styles.image}
            resizeMode="cover"
          />
        ) : null}

        <Text accessibilityRole="header" variant="headlineSmall" style={styles.title}>
          {resolvedCampaign.title}
        </Text>

        { resolvedCampaign.description && (
        <View style={styles.descriptionBox}>
          <InlineHtml
            html={resolvedCampaign.description}
            emptyFallback={t("campaignDescriptionEmpty", { ns: "us3", defaultValue: "No description." })}
          />
        </View>
        )}

        <View style={styles.timeline} accessibilityLabel={t("campaignPublicTimeline", { ns: "us3", defaultValue: "Campaign timeline" })}>
          {([
            { key: "startAt", label: t("campaignPublicStart", { ns: "us3", defaultValue: "Start" }) },
            { key: "airdropAt", label: t("campaignPublicAirdropTitle", { ns: "us3", defaultValue: "Airdrop" }) },
            { key: "endAt", label: t("campaignPublicEnd", { ns: "us3", defaultValue: "End" }) }
          ] as const).map(({ key, label }, index) => {
            const date = resolvedCampaign[key];
            const timestamp = date ? Date.parse(date) : NaN;
            const elapsed = Number.isFinite(timestamp) && timestamp <= now;
            const formattedDate = formatDateTime(date, locale);
            const status = Number.isFinite(timestamp)
              ? elapsed
                ? t("campaignPublicTimelineElapsed", { ns: "us3", defaultValue: "Elapsed" })
                : t("campaignPublicTimelineUpcoming", { ns: "us3", defaultValue: "Upcoming" })
              : "";
            return (
              <View key={key} style={styles.timelineItem} accessible accessibilityLabel={[label, formattedDate, status].filter(Boolean).join(", ")}>
                <View style={styles.timelineMarker}>
                  {index < 2 ? <View style={styles.timelineConnector} /> : null}
                  <View testID={`campaign-timeline-dot-${key}`} style={[styles.timelineDot, elapsed && styles.timelineDotElapsed]} />
                </View>
                <View style={styles.timelineContent}>
                  <Text variant="titleSmall" style={elapsed ? styles.timelineLabelElapsed : undefined}>{label}</Text>
                  <Text variant="bodySmall">{formattedDate}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.metricsRow}>
          <View style={styles.metricBox}>
            <Text variant="titleSmall" style={styles.metricTitle}>
              {t("campaignAirdropAmountLabel", { ns: "us3", defaultValue: "Airdrop amount" })}
            </Text>
            <View style={styles.metricValueRow}>
              <Text
                testID="campaign-airdrop-amount"
                accessibilityLabel={t("campaignPublicAirdropAmountValue", { ns: "us3", defaultValue: "{{amount}} Tokens", amount: airdropAmount })}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={styles.metricValue}
              >{airdropAmount}</Text>
              <TokenSymbolSvg width={32} height={32} color="#FE6E4E" />
            </View>
          </View>
          <View style={styles.metricBox}>
            <Text variant="titleSmall" style={styles.metricTitle}>
              {t("campaignPublicRewardsMultiplier", { ns: "us3", defaultValue: "Rewards multiplier" })}
            </Text>
            <Text testID="campaign-rewards-multiplier" numberOfLines={1} adjustsFontSizeToFit style={styles.metricValue}>×{rewardsMultiplier}</Text>
          </View>
        </View>

        <View style={styles.conditionsBox}>
          <Text accessibilityRole="header" variant="titleSmall" style={styles.sectionTitle}>
            {t("campaignPublicAirdropConditions", { ns: "us3", defaultValue: "Conditions" })}
          </Text>
          <View style={styles.conditionItem}>
            <Text variant="bodySmall" accessible={false}>•</Text>
            <Text testID="campaign-airdrop-condition" variant="bodySmall" style={styles.conditionText}>
              <Text style={styles.conditionLabel}>{t("campaignPublicAirdropTitle", { ns: "us3", defaultValue: "Airdrop" })}: </Text>
              {t("campaignPublicAirdropConditionsText", {
                ns: "us3",
                defaultValue: "Have 2 listings approved by the campaign creator at the time of airdrop."
              })}
            </Text>
          </View>
          <View style={styles.conditionItem}>
            <Text variant="bodySmall" accessible={false}>•</Text>
            <Text testID="campaign-rewards-condition" variant="bodySmall" style={styles.conditionText}>
              <Text style={styles.conditionLabel}>{t("campaignPublicRewardsMultiplier", { ns: "us3", defaultValue: "Rewards multiplier" })}: </Text>
              {t("campaignPublicRewardsConditionsText", {
                ns: "us3",
                defaultValue: "Create a resource or need during the campaign and have it approved by the campaign creator before the campaign ends. Only rewards due during the campaign are multiplied."
              })}
            </Text>
          </View>
        </View>

        {listings?.resources.length ? (
          <View style={styles.listingsBox}>
            <Text accessibilityRole="header" variant="titleSmall" style={styles.sectionTitle}>
              {t("campaignPublicResources", { ns: "us3", defaultValue: "Resources" })}
            </Text>
            {listings.resources.map((item) => (
              <ResourceSearchCard key={item.id} listing={item} onPress={() => setSelectedListing({ kind: "resource", id: item.id })} />
            ))}
          </View>
        ) : null}
        {listings?.needs.length ? (
          <View style={styles.listingsBox}>
            <Text accessibilityRole="header" variant="titleSmall" style={styles.sectionTitle}>
              {t("campaignPublicNeeds", { ns: "us3", defaultValue: "Needs" })}
            </Text>
            {listings.needs.map((item) => (
              <NeedSearchCard key={item.id} listing={item} onPress={() => setSelectedListing({ kind: "need", id: item.id })} />
            ))}
          </View>
        ) : null}
        {listingsError ? (
          <ErrorState
            message={t("campaignPublicListingsError", { ns: "us3", defaultValue: "We could not load the campaign listings." })}
            onRetry={() => setListingsAttempt((attempt) => attempt + 1)}
          />
        ) : null}

        <Divider />

        <View style={styles.actionsBox}>
          {onLaunchNewResource ? (
            <PrimaryButton
              label={t("campaignPublicLaunchResource", { ns: "us3", defaultValue: "Add a resource" })}
              onPress={() => onLaunchNewResource(resolvedCampaign)}
            />
          ) : null}
          {onLaunchNewNeed ? (
            <PrimaryButton
              label={t("campaignPublicLaunchNeed", { ns: "us3", defaultValue: "Add a need" })}
              onPress={() => onLaunchNewNeed(resolvedCampaign)}
            />
          ) : null}
        </View>
      </ScrollView>
    </ScreenContainer>
    </EdgeSwipeBack>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: designTokens.spacing.lg
  },
  content: {
    gap: designTokens.spacing.sm,
    paddingBottom: designTokens.spacing.md
  },
  image: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: designTokens.radius.md,
    backgroundColor: designTokens.colors.primaryContainer
  },
  title: {
    fontFamily: appFontFamilies.title,
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  descriptionBox: {
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.sm
  },
  timeline: {
    alignSelf: "center",
    maxWidth: "100%",
    paddingVertical: designTokens.spacing.sm,
  },
  timelineItem: {
    flexDirection: "row"
  },
  timelineMarker: {
    width: 28,
    justifyContent: "flex-start"
  },
  timelineConnector: {
    position: "absolute",
    top: 10,
    bottom: -10,
    left: 6,
    width: 2,
    backgroundColor: designTokens.colors.primary,
    opacity: 0.25
  },
  timelineDot: {
    width: 14,
    height: 14,
    marginTop: 4,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: designTokens.colors.primary,
    backgroundColor: "white"
  },
  timelineDotElapsed: {
    backgroundColor: designTokens.colors.primary
  },
  timelineLabelElapsed: {
    color: designTokens.colors.primary
  },
  timelineContent: {
    flexShrink: 1,
    paddingBottom: designTokens.spacing.md
  },
  metricsRow: {
    flexDirection: "row",
    gap: designTokens.spacing.sm
  },
  metricBox: {
    flex: 1,
    minWidth: 0,
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.sm,
    gap: designTokens.spacing.xs,
    alignItems: "center",
    justifyContent: "center"
  },
  metricTitle: {
    textAlign: "center"
  },
  metricValueRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center"
  },
  metricValue: {
    flexShrink: 1,
    fontFamily: appFontFamilies.altGeneral,
    fontSize: 32,
    lineHeight: 40,
    color: designTokens.colors.primary
  },
  conditionsBox: {
    gap: designTokens.spacing.xs
  },
  conditionItem: {
    flexDirection: "row",
    gap: designTokens.spacing.sm
  },
  conditionText: {
    flex: 1
  },
  conditionLabel: {
    fontWeight: "700"
  },
  listingsBox: {
    gap: designTokens.spacing.sm
  },
  sectionTitle: {
    fontFamily: appFontFamilies.altGeneral,
    textTransform: "uppercase",
    letterSpacing: 0.4
  },
  actionsBox: {
    flexDirection: "row",
    gap: designTokens.spacing.sm,
    flexWrap: "wrap"
  },
  explanationBox: {
    backgroundColor: designTokens.colors.secondary,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.sm
  }
});