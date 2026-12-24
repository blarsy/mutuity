import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Icon, IconButton, Snackbar, Text } from "react-native-paper";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import * as ExpoLocation from "expo-location";
import { useTranslation } from "react-i18next";

import { AccountAvatar } from "../../components/AccountAvatar";
import { GiftTokensButton } from "../../components/contribution/GiftTokensButton";
import { NavigationBackHeader, PrimaryButton, ScreenContainer } from "../../components/primitives";
import { fetchPublicProfileWithState } from "../../services/graphql/profile";
import { fetchPublicAccountState, requirePublicAccountState } from "../../services/graphql/publicDeletionState";
import { NeedIntensity } from "../../services/graphql/generated";
import type { MyProfileRecord } from "./MyProfileScreen";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";

export interface AccountPublicProfileScreenProps {
  accountId: string;
  profile?: MyProfileRecord | null;
  loading?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  onBack?: () => void;
  onOpenResource?: (resourceId: string) => void;
  onOpenNeed?: (needId: string) => void;
}

function formatPublishedDate(value: string | null, locale: string): string | null {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

export function AccountPublicProfileScreen({
  accountId,
  profile,
  loading = false,
  errorMessage = null,
  onRetry,
  onBack,
  onOpenResource,
  onOpenNeed
}: AccountPublicProfileScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [remote, setRemote] = useState<{ id: string; status: "loading" | "error" | "ready"; profile: MyProfileRecord | null; deleted: boolean } | null>(null);
  const requestVersion = useRef(0);
  const [showMoreInfo, setShowMoreInfo] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const hasInjectedProfile = profile !== undefined;

  const loadProfile = useCallback(async (): Promise<void> => {
    if (hasInjectedProfile) {
      return;
    }

    const version = ++requestVersion.current;
    setRemote({ id: accountId, status: "loading", profile: null, deleted: false });

    try {
      const state = requirePublicAccountState(await fetchPublicAccountState(accountId));
      if (version !== requestVersion.current) return;
      if (state === "DELETED") {
        setRemote({ id: accountId, status: "ready", profile: null, deleted: true });
        return;
      }
      if (state !== "ACTIVE") {
        setRemote({ id: accountId, status: "ready", profile: null, deleted: false });
        return;
      }
      const detail = await fetchPublicProfileWithState(accountId).catch(() => null);
      if (version !== requestVersion.current) return;
      const finalState = requirePublicAccountState(await fetchPublicAccountState(accountId));
      if (version !== requestVersion.current) return;
      if (finalState === "DELETED") {
        setRemote({ id: accountId, status: "ready", profile: null, deleted: true });
      } else if (finalState !== "ACTIVE") {
        setRemote({ id: accountId, status: "ready", profile: null, deleted: false });
      } else if (!detail) {
        setRemote({ id: accountId, status: "error", profile: null, deleted: false });
      } else {
        setRemote({ id: accountId, status: "ready", profile: detail.state === "ACTIVE" && detail.profile?.accountId === accountId ? detail.profile : null, deleted: detail.state === "DELETED" });
      }
    } catch {
      if (version === requestVersion.current) {
        setRemote({ id: accountId, status: "error", profile: null, deleted: false });
      }
    }
  }, [accountId, hasInjectedProfile]);

  useEffect(() => {
    void loadProfile();
    return () => { requestVersion.current += 1; };
  }, [loadProfile]);

  const currentRemote = remote?.id === accountId ? remote : null;
  const resolvedProfile = hasInjectedProfile ? (profile?.accountId === accountId ? profile : null) : currentRemote?.profile ?? null;
  const resolvedLoading = loading || (!hasInjectedProfile && (!currentRemote || currentRemote.status === "loading"));
  const resolvedErrorMessage = errorMessage ?? (!hasInjectedProfile && currentRemote?.status === "error"
    ? t("profileLoadError", { defaultValue: "We could not load this profile." }) : null);
  const profileLinks = resolvedProfile?.profileLinks ?? [];
  const resources = resolvedProfile?.resources ?? [];
  const needs = resolvedProfile?.needs ?? [];
  const location = resolvedProfile?.location;

  const [geocodedLocation, setGeocodedLocation] = useState<{ accountId: string; label: string; latitude: number; longitude: number } | null>(null);

  useEffect(() => {
    const label = location?.label?.trim();
    if (!label || (location?.latitude != null && location?.longitude != null)) {
      setGeocodedLocation(null);
      return;
    }

    let isMounted = true;
    void (async () => {
      try {
        const geocoded = await ExpoLocation.geocodeAsync(label);
        const firstMatch = geocoded[0];
        if (isMounted && firstMatch?.latitude != null && firstMatch?.longitude != null) {
          setGeocodedLocation({ accountId, label, latitude: firstMatch.latitude, longitude: firstMatch.longitude });
        }
      } catch {
        // Silent catch
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [accountId, location?.label, location?.latitude, location?.longitude]);

  const currentGeocode = geocodedLocation?.accountId === accountId && geocodedLocation.label === location?.label?.trim() ? geocodedLocation : null;
  const effectiveLat = location?.latitude ?? currentGeocode?.latitude;
  const effectiveLng = location?.longitude ?? currentGeocode?.longitude;
  const hasLocationMap = Boolean(effectiveLat != null && effectiveLng != null);
  const hasBio = Boolean(resolvedProfile?.bio.trim());
  const hasLocation = Boolean(location?.label?.trim());
  const hasMoreInfo = hasBio || profileLinks.length > 0 || hasLocation;

  const intensityLabelMeta = (intensity: NeedIntensity): { key: string; defaultValue: string } => {
    if (intensity === NeedIntensity.Commitment) {
      return { key: "needIntensityCommitment", defaultValue: "Level 3" };
    }
    if (intensity === NeedIntensity.LegUp) {
      return { key: "needIntensityLegUp", defaultValue: "Level 1" };
    }
    if (intensity === NeedIntensity.RareContribution) {
      return { key: "needIntensityRareContribution", defaultValue: "Level 4" };
    }
    return { key: "needIntensitySharing", defaultValue: "Level 2" };
  };

  const resolveLinkTarget = (url: string): string => {
    const trimmed = url.trim();
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      return trimmed;
    }

    return `https://${trimmed}`;
  };

  const openProfileLink = (url: string): void => {
    const target = resolveLinkTarget(url);
    void Linking.openURL(target).catch(() => {
      setFeedback(t("profileLinkOpenError", { defaultValue: "We could not open this link." }));
    });
  };

  const profileLinkTypeIcons: Record<"website" | "facebook" | "instagram" | "x", string> = {
    website: "web",
    facebook: "facebook",
    instagram: "instagram",
    x: "twitter"
  };

  return (
    <>
      <ScreenContainer testID="account-public-profile-screen" style={styles.root}>
        <NavigationBackHeader
          onBack={onBack}
          accessibilityLabel={t("backLabel", { defaultValue: "Back" })}
        />

      {resolvedLoading ? (
        <View style={styles.stateBody}>
          <ActivityIndicator size="large" />
          <Text variant="bodyMedium" style={styles.stateText}>
            {t("profileLoading", { defaultValue: "Loading profile..." })}
          </Text>
        </View>
      ) : resolvedErrorMessage ? (
        <View style={styles.stateBody}>
          <Text accessibilityRole="alert" variant="bodyMedium" style={styles.stateText}>
            {resolvedErrorMessage}
          </Text>
          <PrimaryButton
            label={t("retry", { defaultValue: "Retry" })}
            onPress={() => {
              if (onRetry) {
                onRetry();
                return;
              }

              void loadProfile();
            }}
          />
        </View>
      ) : !resolvedProfile ? (
        <View style={styles.stateBody}>
          <Text accessibilityRole="alert" variant="bodyMedium" style={styles.stateText}>
            {!hasInjectedProfile && currentRemote?.deleted
              ? t("accountDeletedLabel", { defaultValue: "This account has been deleted." })
              : t("profileNotAvailable", { defaultValue: "This profile is not available." })}
          </Text>
        </View>
      ) : (
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.bodyContent}>
        <View style={styles.identityRow}>
          <AccountAvatar
            authenticated
            displayName={resolvedProfile.displayName}
            avatarUrl={resolvedProfile.avatarUrl}
            size={64}
          />

          <View style={styles.identityTextZone}>
            <Text variant="titleLarge" style={styles.displayNameText}>
              {resolvedProfile.displayName || t("anonymousLabel", { defaultValue: "Anonymous" })}
            </Text>
            {resolvedProfile.location?.label ? (
              <Text variant="bodyMedium" style={styles.secondaryText}>{resolvedProfile.location.label}</Text>
            ) : null}
          </View>
          <GiftTokensButton
            key={accountId}
            recipientAccountId={accountId}
            recipientDisplayName={resolvedProfile.displayName}
          />
        </View>

        {hasMoreInfo ? (
          <Pressable accessibilityRole="button" onPress={() => setShowMoreInfo((current) => !current)} style={styles.moreInfoButton}>
            <Text variant="labelLarge" style={styles.moreInfoText}>
              {showMoreInfo ? t("lessInfoLabel", { defaultValue: "Less info" }) : t("moreInfoLabel", { defaultValue: "More info" })}
            </Text>
          </Pressable>
        ) : null}

        {hasMoreInfo && showMoreInfo ? (
          <View style={styles.sectionCard}>
            {hasBio ? (
              <View style={styles.inlineStack}>
                <Text variant="labelLarge" style={styles.sectionTitle}>{t("bioLabel", { defaultValue: "Bio" })}</Text>
                <Text variant="bodyMedium" style={styles.bioText}>{resolvedProfile.bio.trim()}</Text>
              </View>
            ) : null}

            {profileLinks.length > 0 ? (
              <View style={styles.inlineStack}>
                <Text variant="labelLarge" style={styles.sectionTitle}>{t("linksLabel", { defaultValue: "Links" })}</Text>
                {profileLinks.map((link) => (
                  <Pressable
                    key={`${link.type}-${link.url}`}
                    accessibilityRole="link"
                    style={styles.linkRow}
                    onPress={() => openProfileLink(link.url)}
                  >
                    <IconButton icon={profileLinkTypeIcons[link.type]} size={18} />
                    <View style={styles.linkTextZone}>
                      <Text variant="bodyMedium" style={styles.linkText}>
                        {link.label.trim() || link.url}
                      </Text>
                      <Text variant="bodySmall" style={styles.linkUrlText}>
                        {link.url}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {hasLocation ? (
              <View style={styles.inlineStack}>
                <Text variant="labelLarge" style={styles.sectionTitle}>{t("locationLabel", { defaultValue: "Location" })}</Text>
                <Text variant="bodyMedium" style={styles.locationText}>{location?.label}</Text>
                {hasLocationMap && effectiveLat != null && effectiveLng != null ? (
                  <MapView
                    provider={PROVIDER_GOOGLE}
                    style={styles.map}
                    region={{
                      latitude: effectiveLat,
                      longitude: effectiveLng,
                      latitudeDelta: 0.05,
                      longitudeDelta: 0.05
                    }}
                  >
                    <Marker coordinate={{ latitude: effectiveLat, longitude: effectiveLng }} />
                  </MapView>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {resources.length > 0 ? (
          <View style={styles.sectionCard}>
            <Text variant="labelLarge" style={styles.sectionTitle}>{t("availableResourcesLabel", { defaultValue: "Available resources" })}</Text>
            <View style={styles.resourceList}>
              {resources.map((resource) => (
                <Pressable
                  key={resource.id}
                  style={styles.resourceCard}
                  testID={`resource-card-${resource.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={resource.title}
                  disabled={!onOpenResource}
                  onPress={() => onOpenResource?.(resource.id)}
                >
                  {resource.imageUrls[0] ? (
                    <Image source={{ uri: resource.imageUrls[0] }} style={styles.resourceCardImage} />
                  ) : (
                    <View style={styles.resourceCardImageFallback}>
                      <Icon source="image-outline" size={20} color={designTokens.colors.primary} />
                    </View>
                  )}
                  <View style={styles.resourceCardContent}>
                    <Text variant="labelSmall" style={styles.resourceCardPublishedAt}>
                      {`${t("publishedAtLabel", { defaultValue: "Published" })} ${formatPublishedDate(resource.createdAt, i18n.language) ?? "-"}`}
                    </Text>
                    <View style={styles.resourceCardBody}>
                      <Text variant="titleMedium" numberOfLines={2} style={styles.resourceTitle}>{resource.title}</Text>
                      <Text variant="labelSmall" style={styles.resourceCardAuthor}>
                        {`${t("broughtByLabel", { defaultValue: "Brought by" })} ${resolvedProfile.displayName || t("anonymousLabel", { defaultValue: "Anonymous" })}`}
                      </Text>
                      <View style={styles.resourceCardFlagsRow}>
                        {resource.canBeGifted ? <Text variant="labelSmall" style={styles.resourceCardFlagText}>{t("canBeGiftedLabel", { defaultValue: "Gift" })}</Text> : null}
                        {resource.canBeExchanged ? <Text variant="labelSmall" style={styles.resourceCardFlagText}>{t("canBeExchangedLabel", { defaultValue: "Exchange" })}</Text> : null}
                      </View>
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {needs.length > 0 ? (
          <View style={styles.sectionCard}>
            <Text variant="labelLarge" style={styles.sectionTitle}>{t("availableNeedsLabel", { defaultValue: "Available needs" })}</Text>
            <View style={styles.resourceList}>
              {needs.map((need) => {
                const intensity = intensityLabelMeta(need.intensity);
                return (
                  <Pressable
                    key={need.id}
                    style={styles.resourceCard}
                    testID={`need-card-${need.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={need.title}
                    disabled={!onOpenNeed}
                    onPress={() => onOpenNeed?.(need.id)}
                  >
                    {need.imageUrls?.[0] ? (
                      <Image source={{ uri: need.imageUrls[0] }} style={styles.resourceCardImage} />
                    ) : (
                      <View style={styles.resourceCardImageFallback} testID={`need-card-image-fallback-${need.id}`}>
                        <Icon source="image-outline" size={20} color={designTokens.colors.primary} />
                      </View>
                    )}
                    <View style={styles.resourceCardContent}>
                      <Text variant="labelSmall" style={styles.resourceCardPublishedAt}>
                        {`${t("publishedAtLabel", { defaultValue: "Published" })} ${formatPublishedDate(need.createdAt ?? null, i18n.language) ?? "-"}`}
                      </Text>
                      <View style={styles.resourceCardBody}>
                        <Text variant="titleMedium" numberOfLines={2} style={styles.resourceTitle}>{need.title}</Text>
                        <Text variant="labelSmall" style={styles.resourceCardAuthor}>
                          {`${t("requestedByLabel", { defaultValue: "Requested by" })} ${resolvedProfile.displayName || t("anonymousLabel", { defaultValue: "Anonymous" })}`}
                        </Text>
                        <View style={styles.resourceCardFlagsRow}>
                          <Text variant="labelSmall" style={styles.resourceCardFlagText}>
                            {t(intensity.key, { defaultValue: intensity.defaultValue })}
                          </Text>
                          <Text variant="labelSmall" style={styles.needTokenLine}>
                            {t("needTokenAmount", { defaultValue: "{{amount}} Topes", amount: need.proposedTokenAmount })}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
        </View>
      </ScrollView>
      )}
      </ScreenContainer>
      <Snackbar visible={feedback !== null} onDismiss={() => setFeedback(null)}>
        {feedback ?? ""}
      </Snackbar>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: designTokens.spacing.sm,
    gap: designTokens.spacing.xs
  },
  content: {
    paddingBottom: designTokens.spacing.md
  },
  bodyContent: {
    marginTop: 4,
    gap: designTokens.spacing.md
  },
  stateBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: designTokens.spacing.sm
  },
  stateText: {
    textAlign: "center",
    fontFamily: appFontFamilies.general
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: designTokens.spacing.md,
    backgroundColor: designTokens.colors.secondary,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.md
  },
  identityTextZone: {
    flex: 1,
    gap: designTokens.spacing.xs
  },
  displayNameText: {
    fontFamily: appFontFamilies.altGeneral
  },
  secondaryText: {
    fontFamily: appFontFamilies.general,
    opacity: 0.8
  },
  sectionCard: {
    backgroundColor: designTokens.colors.secondary,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.md,
    gap: designTokens.spacing.xs
  },
  sectionTitle: {
    fontFamily: appFontFamilies.altGeneral,
    textTransform: "uppercase"
  },
  moreInfoButton: {
    backgroundColor: designTokens.colors.secondary,
    borderRadius: designTokens.radius.md,
    paddingVertical: designTokens.spacing.sm,
    paddingHorizontal: designTokens.spacing.md,
    alignItems: "center"
  },
  moreInfoText: {
    fontFamily: appFontFamilies.altGeneral,
    textTransform: "uppercase"
  },
  bioText: {
    fontFamily: appFontFamilies.general
  },
  inlineStack: {
    gap: designTokens.spacing.xs
  },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: designTokens.radius.sm,
    backgroundColor: designTokens.colors.primaryContainer,
    paddingVertical: 2,
    paddingHorizontal: designTokens.spacing.xs
  },
  linkTextZone: {
    flex: 1,
    gap: 2
  },
  linkText: {
    fontFamily: appFontFamilies.general,
    color: designTokens.colors.primary
  },
  linkUrlText: {
    fontFamily: appFontFamilies.general,
    opacity: 0.75
  },
  locationText: {
    fontFamily: appFontFamilies.general
  },
  map: {
    width: "100%",
    height: 180,
    borderRadius: designTokens.radius.sm
  },
  resourceList: {
    gap: designTokens.spacing.sm
  },
  resourceCard: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 12,
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: designTokens.radius.sm,
    padding: designTokens.spacing.sm,
  },
  resourceCardImage: {
    width: 92,
    height: 92,
    borderRadius: designTokens.radius.md,
    backgroundColor: "#fff"
  },
  resourceCardImageFallback: {
    width: 92,
    height: 92,
    borderRadius: designTokens.radius.md,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center"
  },
  resourceCardContent: {
    flex: 1,
    marginRight: 4
  },
  resourceCardPublishedAt: {
    color: designTokens.colors.primary,
    alignSelf: "flex-end",
    fontFamily: appFontFamilies.general,
    fontSize: 10,
    lineHeight: 12
  },
  resourceCardBody: {
    flex: 1,
    justifyContent: "center",
    gap: 2
  },
  resourceTitle: {
    fontFamily: appFontFamilies.altGeneral,
    fontSize: 16,
    lineHeight: 20
  },
  resourceCardAuthor: {
    color: designTokens.colors.primary,
    fontSize: 10,
    lineHeight: 12,
    fontFamily: appFontFamilies.general
  },
  resourceCardFlagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 1
  },
  resourceCardFlagText: {
    textTransform: "uppercase",
    fontSize: 10,
    lineHeight: 12,
    fontFamily: appFontFamilies.altGeneral,
    letterSpacing: 0.35
  },
  needTokenLine: {
    color: designTokens.colors.primary,
    fontFamily: appFontFamilies.general,
    fontSize: 10,
    lineHeight: 12
  }
});
