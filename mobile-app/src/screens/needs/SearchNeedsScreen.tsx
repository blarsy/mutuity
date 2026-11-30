import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Slider from "@react-native-community/slider";
import { Checkbox, Chip, Divider, Icon, IconButton, Text, TextInput } from "react-native-paper";
import { useTranslation } from "react-i18next";

import {
  AppSegmentedButtons,
  FormTextInput,
  PickerDialog,
  ProximityLocationEditor,
  ScreenContainer
} from "../../components/primitives";
import { EmptyState } from "../../components/state/EmptyState";
import { ErrorState } from "../../components/state/ErrorState";
import { LoadingState } from "../../components/state/LoadingState";
import { CampaignExplainerButton } from "../../components/campaignExplainer/CampaignExplainerButton";
import { NeedSearchCard } from "../../components/listings/SearchListingCards";
import { fetchLinkableCampaigns, type LinkableCampaignItem } from "../../services/graphql/campaigns";
import {
  fetchSearchNeeds,
  type NeedItem,
  type SearchNeedsFilters
} from "../../services/graphql/needs";
import { NeedIntensity } from "../../services/graphql/generated";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";
import { DEFAULT_SEARCH_DISTANCE_KM, useSearchReferenceLocation } from "../../services/location/useSearchReferenceLocation";

const MAX_DISTANCE_KM = 50;

interface ProximityOptionRowProps {
  title: string;
  value: boolean;
  onChange: (newValue: boolean) => void;
}

function ProximityOptionRow({ title, value, onChange }: ProximityOptionRowProps): React.JSX.Element {
  const color = value ? designTokens.colors.primary : "#000";

  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} onPress={() => onChange(!value)}>
      <View style={styles.optionSelectRow}>
        <Icon source={value ? "checkbox-marked" : "checkbox-blank-outline"} size={28} color={color} />
        <Text variant="bodyMedium" style={[styles.optionSelectText, { color }]}>
          {title}
        </Text>
      </View>
    </Pressable>
  );
}

export interface SearchNeedsScreenProps {
  needs?: NeedItem[];
  campaignOptions?: LinkableCampaignItem[];
  loading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  onSwitchToResources?: () => void;
  onOpenNeed?: (need: NeedItem) => void;
  currentAccountId?: string | null;
  onOpenCampaign?: (campaignId: string) => void;
}

function intensityLabelMeta(intensity: NeedIntensity): { key: string; defaultValue: string } {
  if (intensity === NeedIntensity.Commitment) {
    return { key: "needIntensityCommitment", defaultValue: "Commitment" };
  }

  if (intensity === NeedIntensity.LegUp) {
    return { key: "needIntensityLegUp", defaultValue: "Leg up" };
  }

  if (intensity === NeedIntensity.RareContribution) {
    return { key: "needIntensityRareContribution", defaultValue: "Rare contribution" };
  }

  return { key: "needIntensitySharing", defaultValue: "Sharing" };
}

function intensityFilterOptions(): NeedIntensity[] {
  return [NeedIntensity.Sharing, NeedIntensity.Commitment, NeedIntensity.LegUp, NeedIntensity.RareContribution];
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [delayMs, value]);

  return debouncedValue;
}

export function SearchNeedsScreen({
  needs,
  campaignOptions: injectedCampaignOptions,
  loading = false,
  errorMessage = null,
  onRetry,
  onSwitchToResources,
  onOpenNeed,
  currentAccountId = null,
  onOpenCampaign
}: SearchNeedsScreenProps): React.JSX.Element {
  const { t } = useTranslation(["common", "us2"]);
  const defaultLocationLabel = t("locationDefault", { defaultValue: "Tournai center" });
  const { referenceLocation, setReferenceLocation, resetReferenceLocation } = useSearchReferenceLocation(
    currentAccountId, defaultLocationLabel, t("currentLocationLabel", { defaultValue: "Current location" })
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [maxTokenAmount, setMaxTokenAmount] = useState("");
  const [selectedIntensities, setSelectedIntensities] = useState<NeedIntensity[]>([]);
  const [selectedCampaignIds, setSelectedCampaignIds] = useState<string[]>([]);
  const [showCampaignsDialog, setShowCampaignsDialog] = useState(false);
  const [hideClaimedNeeds, setHideClaimedNeeds] = useState(false);
  const [showProximity, setShowProximity] = useState(false);
  const [distanceFilter, setDistanceFilter] = useState(String(DEFAULT_SEARCH_DISTANCE_KM));
  const [excludeUnlocated, setExcludeUnlocated] = useState(false);
  const [remoteResult, setRemoteResult] = useState<{ accountId: string | null; needs: NeedItem[] } | null>(null);
  const [campaignOptions, setCampaignOptions] = useState<LinkableCampaignItem[]>(injectedCampaignOptions ?? []);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const hasInjectedNeeds = needs !== undefined;
  const hasInjectedCampaignOptions = injectedCampaignOptions !== undefined;

  const filterSnapshot = useMemo(
    () => ({
      searchTerm,
      maxTokenAmount,
      selectedIntensities,
      selectedCampaignIds,
      hideClaimedNeeds,
      distanceFilter,
      excludeUnlocated,
      referenceLocationLabel: referenceLocation?.label ?? null,
      referenceLatitude: referenceLocation?.latitude,
      referenceLongitude: referenceLocation?.longitude
    }),
    [
      distanceFilter,
      excludeUnlocated,
      hideClaimedNeeds,
      maxTokenAmount,
      referenceLocation,
      searchTerm,
      selectedCampaignIds,
      selectedIntensities
    ]
  );
  const distanceKmValue = useMemo(() => {
    const parsed = Number.parseFloat(distanceFilter);
    if (!Number.isFinite(parsed)) {
      return DEFAULT_SEARCH_DISTANCE_KM;
    }
    return Math.max(1, Math.min(MAX_DISTANCE_KM, parsed));
  }, [distanceFilter]);
  const hasReferenceLocation = referenceLocation !== null;
  const unresolvedLocation = hasReferenceLocation &&
    (!Number.isFinite(referenceLocation.latitude) || !Number.isFinite(referenceLocation.longitude));
  const serverFilters = useMemo(() => ({
    searchTerm: searchTerm.trim(),
    distanceKm: hasReferenceLocation ? distanceKmValue : null,
    latitude: referenceLocation?.latitude ?? null,
    longitude: referenceLocation?.longitude ?? null
  }), [searchTerm, hasReferenceLocation, distanceKmValue, referenceLocation?.latitude, referenceLocation?.longitude]);
  const debouncedServerFilters = useDebouncedValue(serverFilters, 500);
  const currentMaxTokenAmount = useMemo(() => {
    const parsed = Number.parseInt(filterSnapshot.maxTokenAmount, 10);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
  }, [filterSnapshot.maxTokenAmount]);

  useEffect(() => {
    if (hasInjectedNeeds) {
      return;
    }
    let active = true;
    setRemoteLoading(true);
    setRemoteError(false);

    if (unresolvedLocation) {
      setRemoteLoading(false);
      return () => { active = false; };
    }
    // Cancel previous requests as soon as an input changes, not after debounce.
    if (serverFilters !== debouncedServerFilters) {
      return () => { active = false; };
    }

    const filters: SearchNeedsFilters = {
      searchTerm: debouncedServerFilters.searchTerm,
      currentAccountId,
      distanceKm: debouncedServerFilters.distanceKm,
      referenceLocation:
        debouncedServerFilters.latitude !== null && debouncedServerFilters.longitude !== null
          ? {
              latitude: debouncedServerFilters.latitude,
              longitude: debouncedServerFilters.longitude
            }
          : null
    };

    void fetchSearchNeeds(filters).then((nextNeeds) => {
      if (active) setRemoteResult({ accountId: currentAccountId, needs: nextNeeds });
    }).catch(() => {
      if (active) setRemoteError(true);
    }).finally(() => {
      if (active) setRemoteLoading(false);
    });
    return () => { active = false; };
  }, [currentAccountId, debouncedServerFilters, serverFilters, hasInjectedNeeds, retryCount, unresolvedLocation]);

  useEffect(() => {
    if (hasInjectedCampaignOptions) {
      return;
    }

    void fetchLinkableCampaigns()
      .then(setCampaignOptions)
      .catch(() => setCampaignOptions([]));
  }, [hasInjectedCampaignOptions]);

  const hasRemoteResult = remoteResult !== null && remoteResult.accountId === currentAccountId;
  const sourceNeeds = hasInjectedNeeds ? needs : hasRemoteResult ? remoteResult.needs : [];
  const campaignTitleById = useMemo(
    () => new Map(campaignOptions.map((campaign) => [campaign.id, campaign.title])),
    [campaignOptions]
  );

  const filteredNeeds = useMemo(() => {
    const normalizedSearch = filterSnapshot.searchTerm.trim().toLowerCase();
    const maxDistance = Number.parseFloat(filterSnapshot.distanceFilter);
    const hasDistanceFilter = Number.isFinite(maxDistance);
    const hasReferenceLocation = filterSnapshot.referenceLocationLabel !== null;

    return sourceNeeds.filter((need) => {
      const matchesSearch =
        !hasInjectedNeeds || normalizedSearch.length === 0 ||
        `${need.title} ${need.description}`.toLowerCase().includes(normalizedSearch);
      const matchesIntensity =
        filterSnapshot.selectedIntensities.length === 0 ||
        filterSnapshot.selectedIntensities.includes(need.intensity);
      const matchesTokenAmount = currentMaxTokenAmount === null || need.proposedTokenAmount <= currentMaxTokenAmount;
      const matchesCampaign =
        filterSnapshot.selectedCampaignIds.length === 0 ||
        (need.campaignIds ?? (need.campaignId ? [need.campaignId] : []))
          .some((id) => filterSnapshot.selectedCampaignIds.includes(id));
      const matchesClaimedVisibility = !filterSnapshot.hideClaimedNeeds || !need.isClaimedByCurrentAccount;
      const matchesDistance =
        !hasInjectedNeeds || !hasReferenceLocation || !hasDistanceFilter || !need.located || need.distanceKm <= maxDistance;
      const matchesUnlocated = !filterSnapshot.excludeUnlocated || need.located;

      return (
        matchesSearch &&
        matchesIntensity &&
        matchesTokenAmount &&
        matchesCampaign &&
        matchesClaimedVisibility &&
        matchesDistance &&
        matchesUnlocated
      );
    });
  }, [currentMaxTokenAmount, filterSnapshot, sourceNeeds, hasInjectedNeeds]);

  const resolvedLoading = loading || (!hasInjectedNeeds && remoteLoading);
  const resolvedErrorMessage = errorMessage ?? (!hasInjectedNeeds && remoteError
    ? t("needsLoadError", { ns: "us2", defaultValue: "We could not load needs." }) : null);

  const toggleIntensity = (intensity: NeedIntensity): void => {
    setSelectedIntensities((previous) =>
      previous.includes(intensity)
        ? previous.filter((value) => value !== intensity)
        : [...previous, intensity]
    );
  };

  const handleRetry = (): void => {
    if (onRetry) {
      onRetry();
      return;
    }

    setRetryCount((count) => count + 1);
  };

  const clearFilters = (): void => {
    setSearchTerm("");
    setMaxTokenAmount("");
    setSelectedIntensities([]);
    setSelectedCampaignIds([]);
    setHideClaimedNeeds(false);
    setDistanceFilter(String(DEFAULT_SEARCH_DISTANCE_KM));
    setExcludeUnlocated(false);
    resetReferenceLocation();
  };

  if (resolvedErrorMessage && !hasRemoteResult && !hasInjectedNeeds) {
    return <ErrorState message={resolvedErrorMessage} onRetry={handleRetry} />;
  }

  return (
    <ScreenContainer testID="search-needs-screen" style={styles.root}>
      <AppSegmentedButtons
        value="needs"
        onValueChange={(value) => {
          if (value === "resources") {
            onSwitchToResources?.();
          }
        }}
        buttons={[
          {
            value: "resources",
            label: t("resourcesLabel", { defaultValue: "Resources" }),
            accessibilityLabel: t("resourceSearchLabel", { defaultValue: "Search resources" })
          },
          {
            value: "needs",
            label: t("needsLabel", { defaultValue: "Needs" }),
            accessibilityLabel: t("searchNeedsLabel", { ns: "us2", defaultValue: "Search needs" })
          }
        ]}
      />

      <ScrollView style={styles.contentScroll} contentContainerStyle={styles.content}>
        <View style={styles.searchRow}>
          <FormTextInput
            label={t("searchNeedsLabel", { ns: "us2", defaultValue: "Search needs" })}
            placeholder={t("searchNeedsPlaceholder", { ns: "us2", defaultValue: "Search needs" })}
            value={searchTerm}
            onChangeText={setSearchTerm}
            style={styles.searchField}
            right={<TextInput.Icon icon="magnify" />}
          />
          <IconButton
            icon="refresh"
            mode="contained-tonal"
            onPress={handleRetry}
            accessibilityLabel={t("retry", { ns: "common", defaultValue: "Retry" })}
          />
        </View>

        <FormTextInput
          label={t("maxNeedTokenAmountLabel", { ns: "us2", defaultValue: "Max Tope amount" })}
          accessibilityLabel={t("maxNeedTokenAmountLabel", { ns: "us2", defaultValue: "Max Tope amount" })}
          value={maxTokenAmount}
          onChangeText={setMaxTokenAmount}
          keyboardType="number-pad"
        />

        <Divider />

        <Pressable
          accessibilityRole="button"
          onPress={() => setShowCampaignsDialog(true)}
          testID="needs-campaign-filter-button"
        >
          <View style={styles.accordionHeader}>
            <View>
              <View style={styles.accordionTitleRow}>
                <Text variant="titleSmall">{t("campaignsLabel", { defaultValue: "Campaigns" })}</Text>
                <CampaignExplainerButton
                  accessibilityLabel={t("campaignsExplainLabel", { defaultValue: "What is a campaign?" })}
                  testID="campaign-explainer-button"
                />
              </View>
              <Text variant="bodySmall" style={styles.accordionSubtitle}>
                {selectedCampaignIds.length === 0
                  ? t("allCampaignsLabel", { defaultValue: "All campaigns" })
                  : `${selectedCampaignIds.length} ${t("selectedLabel", { defaultValue: "selected" })}`}
              </Text>
            </View>
            <IconButton icon="chevron-right" size={18} onPress={() => setShowCampaignsDialog(true)} />
          </View>
        </Pressable>

        {selectedCampaignIds.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.campaignChipsRow}>
            {selectedCampaignIds.map((campaignId) => (
              <Chip
                key={campaignId}
                mode="flat"
                onClose={() =>
                  setSelectedCampaignIds((previous) => previous.filter((value) => value !== campaignId))
                }
              >
                {campaignTitleById.get(campaignId) ?? campaignId}
              </Chip>
            ))}
          </ScrollView>
        ) : null}

        <Divider />

        <View>
          <Text variant="titleSmall" style={styles.sectionTitle}>
            {t("needIntensityFilterLabel", { ns: "us2", defaultValue: "Need intensity filter" })}
          </Text>
          <View style={styles.chipsRow}>
            {intensityFilterOptions().map((intensity) => (
              <Chip
                mode="outlined"
                key={`intensity-${String(intensity)}`}
                selected={selectedIntensities.includes(intensity)}
                onPress={() => toggleIntensity(intensity)}
                testID={`need-intensity-chip-${String(intensity).toLowerCase()}`}
              >
                {t(intensityLabelMeta(intensity).key, {
                  ns: "us2",
                  defaultValue: intensityLabelMeta(intensity).defaultValue
                })}
              </Chip>
            ))}
          </View>
        </View>

        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={t("hideClaimedNeeds", { ns: "us2", defaultValue: "Hide claimed needs" })}
          accessibilityState={{ checked: hideClaimedNeeds }}
          onPress={() => setHideClaimedNeeds((previous) => !previous)}
        >
          <View style={styles.checkboxRow}>
            <Checkbox status={hideClaimedNeeds ? "checked" : "unchecked"} />
            <Text>{t("hideClaimedNeeds", { ns: "us2", defaultValue: "Hide claimed needs" })}</Text>
          </View>
        </Pressable>

        <Divider />

        <Pressable accessibilityRole="button" onPress={() => setShowProximity((previous) => !previous)}>
          <View style={styles.accordionHeader}>
            <Text variant="titleSmall">{t("proximityTitle", { defaultValue: "Proximity" })}</Text>
            <IconButton
              icon={showProximity ? "chevron-up" : "chevron-right"}
              size={18}
              onPress={() => setShowProximity((previous) => !previous)}
            />
          </View>
        </Pressable>

        {showProximity ? (
          <View style={styles.proximitySection}>
            <ProximityLocationEditor value={referenceLocation} onChange={setReferenceLocation} />
            {unresolvedLocation ? (
              <Text>{t("locationLookupFailedLabel", { defaultValue: "Unable to retrieve location details right now." })}</Text>
            ) : null}

            {hasReferenceLocation ? (
              <View style={styles.distanceZone}>
                <Text variant="bodySmall" style={styles.distanceSummaryText}>
                  {t("maxDistanceLabel", {
                    defaultValue: "{{distance}} km max",
                    distance: Math.round(distanceKmValue)
                  })}
                </Text>

                <Slider
                  minimumValue={1}
                  maximumValue={MAX_DISTANCE_KM}
                  step={5}
                  value={distanceKmValue}
                  minimumTrackTintColor={designTokens.colors.primary}
                  maximumTrackTintColor={designTokens.colors.primary}
                  thumbTintColor={designTokens.colors.primary}
                  style={styles.proximitySlider}
                  onValueChange={(nextValue) => setDistanceFilter(String(Math.round(nextValue)))}
                />

                <ProximityOptionRow
                  title={t("excludeUnlocatedLabel", { defaultValue: "Exclude unlocated needs" })}
                  value={excludeUnlocated}
                  onChange={setExcludeUnlocated}
                />
              </View>
            ) : null}
          </View>
        ) : null}

        {resolvedErrorMessage ? <ErrorState message={resolvedErrorMessage} onRetry={handleRetry} /> : null}
        {!hasInjectedNeeds && sourceNeeds.length >= 50 ? (
          <Text variant="bodySmall">{t("searchNeedsLimit", { ns: "us2", defaultValue: "Showing up to 50 results. Refine your search; other matches may be missing." })}</Text>
        ) : null}
        {resolvedLoading ? <LoadingState label={t("loading", { ns: "common", defaultValue: "Loading..." })} /> : null}
        {resolvedLoading && sourceNeeds.length === 0 ? null : filteredNeeds.length === 0 ? (
          <EmptyState
            message={t("searchNeedsEmpty", {
              ns: "us2",
              defaultValue: "No needs found. Try changing your filters."
            })}
            actionLabel={t("clearFiltersLabel", { ns: "common", defaultValue: "Clear filters" })}
            onActionPress={clearFilters}
          />
        ) : (
          <View style={styles.list}>
            {filteredNeeds.map((need) => (
              <NeedSearchCard
                key={need.id}
                listing={need}
                {...(onOpenNeed ? { onPress: () => onOpenNeed(need) } : {})}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <PickerDialog
        visible={showCampaignsDialog}
        title={t("campaignsLabel", { defaultValue: "Campaigns" })}
        items={campaignOptions.map((campaign) => ({
          value: campaign.id,
          label: campaign.title,
          ...(onOpenCampaign
            ? {
                actionIcon: "eye",
                actionAccessibilityLabel: t("openCampaignPublic", { defaultValue: "View campaign" })
              }
            : {})
        }))}
        selectedValues={selectedCampaignIds}
        onDismiss={() => setShowCampaignsDialog(false)}
        onChange={setSelectedCampaignIds}
        {...(onOpenCampaign ? { onItemAction: (item: { value: string }) => onOpenCampaign(item.value) } : {})}
        testID="needs-campaign-filter-dialog"
      />

    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: designTokens.spacing.lg,
    paddingBottom: designTokens.spacing.sm
  },
  contentScroll: {
    flex: 1,
    marginTop: designTokens.spacing.sm
  },
  content: {
    gap: designTokens.spacing.sm,
    paddingBottom: designTokens.spacing.md
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: designTokens.spacing.xs
  },
  searchField: {
    flex: 1,
    backgroundColor: "#fff"
  },
  sectionTitle: {
    fontFamily: appFontFamilies.altGeneral,
    textTransform: "uppercase",
    letterSpacing: 0.4
  },
  accordionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  accordionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: designTokens.spacing.xs
  },
  accordionSubtitle: {
    opacity: 0.75
  },
  campaignChipsRow: {
    gap: designTokens.spacing.xs,
    paddingVertical: designTokens.spacing.xs
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: designTokens.spacing.xs,
    marginTop: designTokens.spacing.xs
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center"
  },
  proximitySection: {
    gap: 4
  },
  distanceZone: {
    gap: 2
  },
  distanceSummaryText: {
    textAlign: "center"
  },
  proximitySlider: {
    width: "80%",
    alignSelf: "center",
    paddingVertical: 20
  },
  optionSelectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 5,
    flexShrink: 1
  },
  optionSelectText: {
    flexShrink: 1
  },
  list: {
    gap: designTokens.spacing.sm
  }
});
