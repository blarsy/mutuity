import React, { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { logUserActionError } from "../../services/monitoring/logger";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent
} from "react-native";
import { Banner, Chip, IconButton, Snackbar, Text } from "react-native-paper";

import { AppButton as Button } from "../../components/primitives/AppButton";
import { useTranslation } from "react-i18next";
import ChatIcon from "../../assets/img/CHAT.svg";

import { FormTextInput, NavigationBackHeader, ThemedDialog } from "../../components/primitives";
import { EdgeSwipeBack } from "../../components/primitives/EdgeSwipeBack";
import { InlineHtml } from "../../components/InlineHtml";
import { ListingLocation } from "../../components/ListingLocation";
import { ListingAuthPrompt } from "../../components/ListingAuthPrompt";
import { ListingCampaignBadge } from "../../components/ListingCampaignBadge";
import { TokenAmount } from "../../components/TokenAmount";
import { claimNeedById, fetchNeedById, type NeedDetailItem } from "../../services/graphql/needs";
import { fetchPublicListingState } from "../../services/graphql/publicDeletionState";
import type { ListingCampaign } from "../../services/graphql/listingCampaign";
import { NeedClaimStatus, NeedIntensity } from "../../services/graphql/generated";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";
import { CampaignPublicInfoScreen } from "../campaigns/CampaignPublicInfoScreen";

const IMAGE_BORDER_RADIUS = 12;

interface NeedDetailScreenProps {
  needId: string;
  need?: NeedDetailItem | null;
  loading?: boolean;
  errorMessage?: string | null;
  currentAccountId?: string | null;
  /** Optional public campaign for isolated stories/tests; null means none. */
  campaignBadge?: ListingCampaign | null;
  onBack?: () => void;
  onOpenCreatorAccount?: (accountId: string) => void;
  onOpenNeedChat?: (need: NeedDetailItem) => void;
  onRetry?: () => void;
}

interface DetailFieldProps {
  title: string;
  titleOnOwnLine?: boolean;
  children: React.ReactNode;
}

function DetailField({ title, titleOnOwnLine = false, children }: DetailFieldProps): React.JSX.Element {
  return (
    <View style={titleOnOwnLine ? styles.fieldOwnLine : styles.fieldInline}>
      <Text variant="labelLarge" style={styles.fieldTitle}>{title}</Text>
      {titleOnOwnLine ? children : <View style={styles.fieldInlineContent}>{children}</View>}
    </View>
  );
}

function NeedInfoChip({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Chip style={styles.infoChip} compact>
      <Text variant="bodyMedium" style={styles.infoChipText}>{children}</Text>
    </Chip>
  );
}

function formatDate(value: string | null, locale: string): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function hasNeedExpired(expiresAt: string | null | undefined): boolean {
  return Boolean(expiresAt && new Date(expiresAt).getTime() <= Date.now());
}

function intensityTranslation(intensity: NeedIntensity): { key: string; defaultValue: string } {
  if (intensity === NeedIntensity.Commitment) return { key: "needIntensityCommitment", defaultValue: "Level 3" };
  if (intensity === NeedIntensity.LegUp) return { key: "needIntensityLegUp", defaultValue: "Level 1" };
  if (intensity === NeedIntensity.RareContribution) return { key: "needIntensityRareContribution", defaultValue: "Level 4" };
  return { key: "needIntensitySharing", defaultValue: "Level 2" };
}

export function NeedDetailScreen(props: NeedDetailScreenProps): React.JSX.Element {
  return <NeedDetailScreenContent key={JSON.stringify([props.needId, props.currentAccountId ?? null])} {...props} />;
}

function NeedDetailScreenContent({
  needId,
  need,
  loading = false,
  errorMessage = null,
  currentAccountId = null,
  campaignBadge,
  onBack,
  onOpenCreatorAccount,
  onOpenNeedChat,
  onRetry
}: NeedDetailScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation(["common", "us2"]);
  const [remote, setRemote] = useState<{ status: "loading" | "error" | "ready"; need: NeedDetailItem | null; deleted: boolean } | null>(null);
  const requestVersion = useRef(0);
  const mounted = useRef(false);
  const [focusedImageUrl, setFocusedImageUrl] = useState<string | null>(null);
  const [openedCampaignId, setOpenedCampaignId] = useState<string | null>(null);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [claimDialogVisible, setClaimDialogVisible] = useState(false);
  const [authPromptVisible, setAuthPromptVisible] = useState(false);
  const [claimMessage, setClaimMessage] = useState("");
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [claimErrorMessage, setClaimErrorMessage] = useState<string | null>(null);
  const [claimSuccessVisible, setClaimSuccessVisible] = useState(false);
  const [submittedClaim, setSubmittedClaim] = useState<NeedDetailItem["ownClaim"]>(null);
  const [, refreshExpiration] = useReducer((version: number) => version + 1, 0);
  const hasInjectedNeed = need !== undefined;

  const loadNeed = useCallback(async (): Promise<void> => {
    if (hasInjectedNeed) return;
    const version = ++requestVersion.current;
    setRemote({ status: "loading", need: null, deleted: false });
    try {
      const result = await fetchNeedById(needId, currentAccountId);
      if (version !== requestVersion.current) return;
      const deleted = !result && await fetchPublicListingState("need", needId) === "DELETED";
      if (version === requestVersion.current) setRemote({ status: "ready", need: result, deleted });
    } catch {
      if (version === requestVersion.current) setRemote({ status: "error", need: null, deleted: false });
    }
  }, [currentAccountId, hasInjectedNeed, needId]);

  useEffect(() => {
    mounted.current = true;
    if (hasInjectedNeed) setRemote(null);
    else void loadNeed();
    return () => { mounted.current = false; requestVersion.current += 1; };
  }, [hasInjectedNeed, loadNeed]);

  const resolvedNeed = hasInjectedNeed ? need : remote?.need ?? null;
  const resolvedLoading = loading || (!hasInjectedNeed && (!remote || remote.status === "loading"));
  const resolvedErrorMessage = errorMessage ?? (!hasInjectedNeed && remote?.status === "error"
    ? t("needLoadError", { ns: "us2", defaultValue: "We could not load this need." }) : null);
  const isExpired = hasNeedExpired(resolvedNeed?.expiresAt);
  const isInactive = resolvedNeed?.isActive === false;
  const images = resolvedNeed?.imageUrls ?? [];
  const windowDimension = Dimensions.get("window");
  const viewportWidth = Math.max(0, windowDimension.width - 20);
  const viewportHeight = Math.min(380, Math.max(220, Math.round(windowDimension.height * 0.35)));
  const imageSize = Math.min(windowDimension.width >= 768 ? 400 : 300, viewportWidth, viewportHeight);
  useEffect(() => { setCurrentImageIndex(0); }, [resolvedNeed?.id]);

  const handleImageScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    const page = Math.round(event.nativeEvent.contentOffset.x / viewportWidth);
    setCurrentImageIndex(Math.max(0, Math.min(images.length - 1, page)));
  };

  const handleSubmitClaim = (): void => {
    if (!resolvedNeed || resolvedNeed.isActive === false || hasNeedExpired(resolvedNeed.expiresAt)) {
      setClaimDialogVisible(false);
      return;
    }
    if (!currentAccountId) {
      setClaimDialogVisible(false);
      setAuthPromptVisible(true);
      return;
    }
    setClaimSubmitting(true);
    setClaimErrorMessage(null);

    void claimNeedById(needId, claimMessage.trim() || null)
      .then((claim) => {
        if (!mounted.current) return;
        if (!claim) {
          throw new Error("Need claim was not created");
        }

        setSubmittedClaim({
          id: claim.id,
          message: claimMessage.trim() || null,
          status: claim.status
        });
        setClaimDialogVisible(false);
        setClaimSuccessVisible(true);
      })
      .catch((error: unknown) => {
        if (!mounted.current) return;
        logUserActionError("need-claim-failed", error);
        setClaimErrorMessage(t("claimNeedError", { ns: "us2", defaultValue: "We could not claim this need." }));
      })
      .finally(() => {
        if (mounted.current) setClaimSubmitting(false);
      });
  };

  if (openedCampaignId) {
    return <CampaignPublicInfoScreen campaignId={openedCampaignId} currentAccountId={currentAccountId} onBack={() => setOpenedCampaignId(null)} />;
  }

  if (resolvedLoading || resolvedErrorMessage || !resolvedNeed) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <View style={styles.stateRoot}>
        <NavigationBackHeader onBack={onBack} accessibilityLabel={t("backLabel", { defaultValue: "Back" })} />
        <View style={styles.stateBody}>
          {resolvedLoading ? <ActivityIndicator size="large" /> : null}
          <Text accessibilityRole={resolvedErrorMessage || !resolvedNeed ? "alert" : undefined} style={styles.stateText}>
            {resolvedLoading
              ? t("loading", { defaultValue: "Loading..." })
              : resolvedErrorMessage ?? (!hasInjectedNeed && remote?.deleted
                ? t("listingDeletedLabel", { defaultValue: "This listing has been deleted." })
                : t("needNotAvailableLabel", { ns: "us2", defaultValue: "This need is not available anymore." }))}
          </Text>
          {resolvedErrorMessage ? (
            <IconButton icon="refresh" accessibilityLabel={t("retry", { defaultValue: "Retry" })} onPress={onRetry ?? (() => void loadNeed())} />
          ) : null}
        </View>
      </View>
      </EdgeSwipeBack>
    );
  }

  const intensityMeta = intensityTranslation(resolvedNeed.intensity);
  const isViewerOwner = resolvedNeed.creatorAccountId === currentAccountId;
  const existingClaim = submittedClaim ?? resolvedNeed.ownClaim;
  const requirements = [
    resolvedNeed.objectRequired ? t("needObjectRequiredLabel", { ns: "us2", defaultValue: "Object required" }) : null,
    resolvedNeed.competenceRequired ? t("needCompetenceRequiredLabel", { ns: "us2", defaultValue: "Competence required" }) : null,
    resolvedNeed.toolingRequired ? t("needToolingRequiredLabel", { ns: "us2", defaultValue: "Tooling required" }) : null,
    resolvedNeed.multiplePeopleRequired ? t("needMultiplePeopleRequiredLabel", { ns: "us2", defaultValue: "Multiple people required" }) : null
  ].filter((value): value is string => value !== null);

  return (
    <EdgeSwipeBack onBack={onBack} enabled={!authPromptVisible && !claimDialogVisible && !focusedImageUrl}>
    <View style={styles.root} testID="need-detail-screen">
      {onBack ? (
        <View style={styles.backHeader}>
          <NavigationBackHeader onBack={onBack} accessibilityLabel={t("backLabel", { defaultValue: "Back" })} />
        </View>
      ) : null}
      <ScrollView testID="need-detail-scroll" contentContainerStyle={[styles.content, onBack && styles.contentBelowHeader]}>
      <View style={styles.bodyContent}>
        <Text accessibilityRole="header" variant="bodyMedium" style={styles.listingTitle}>{resolvedNeed.title}</Text>

        {isExpired || isInactive ? (
          <Banner visible>
            {t("needEndedNotice", { ns: "us2", defaultValue: "This need is no longer active." })}
          </Banner>
        ) : null}

        {images.length > 0 ? (
          <View style={[styles.galleryFrame, { height: viewportHeight }]}>
            <ListingCampaignBadge kind="need" listingId={resolvedNeed.id} onOpenCampaign={setOpenedCampaignId} {...(campaignBadge !== undefined ? { campaign: campaignBadge } : {})} />
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={handleImageScrollEnd}>
              {images.map((imageUrl, index) => (
                <View key={`${resolvedNeed.id}-${index}`} style={[styles.gallerySlide, { width: viewportWidth }]}>
                  <Pressable onPress={() => setFocusedImageUrl(imageUrl)}>
                    <Image source={{ uri: imageUrl }} style={[styles.needImage, { width: imageSize, height: imageSize }]} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {images.length > 1 ? (
          <View style={styles.imageDotsRow}>
            {images.map((_, index) => <View key={`${resolvedNeed.id}-dot-${index}`} style={[styles.imageDot, index === currentImageIndex && styles.imageDotActive]} />)}
          </View>
        ) : null}

        <DetailField title={t("requestedByLabel", { defaultValue: "Requested by" })} titleOnOwnLine>
          <View style={styles.creatorRow}>
            { images.length === 0 && (
              <ListingCampaignBadge kind="need" listingId={resolvedNeed.id} onOpenCampaign={setOpenedCampaignId} {...(campaignBadge !== undefined ? { campaign: campaignBadge } : {})} />
            )}
            <Pressable
              disabled={!onOpenCreatorAccount}
              accessibilityRole={onOpenCreatorAccount ? "button" : undefined}
              onPress={() => onOpenCreatorAccount?.(resolvedNeed.creatorAccountId)}
              style={styles.creatorNameZone}
            >
              <Text variant="bodyMedium" style={styles.creatorNameText}>{resolvedNeed.creatorDisplayName}</Text>
            </Pressable>
            {!isViewerOwner && (!currentAccountId || onOpenNeedChat) ? (
              <IconButton
                icon={() => <ChatIcon width={26} height={26} />}
                size={22}
                onPress={() => {
                  if (!currentAccountId) {
                    setAuthPromptVisible(true);
                    return;
                  }
                  onOpenNeedChat?.(resolvedNeed);
                }}
                accessibilityLabel={t("chatLabel", { defaultValue: "Chat" })}
              />
            ) : null}
            {!isViewerOwner ? (
              <Button
                mode="contained"
                style={styles.claimButton}
                disabled={isExpired || isInactive}
                onPress={() => {
                  if (resolvedNeed.isActive === false || hasNeedExpired(resolvedNeed.expiresAt)) {
                    refreshExpiration();
                    return;
                  }
                  if (!currentAccountId) {
                    setAuthPromptVisible(true);
                    return;
                  }
                  setClaimMessage(existingClaim?.message ?? "");
                  setClaimErrorMessage(null);
                  setClaimDialogVisible(true);
                }}
              >
                {existingClaim?.status === NeedClaimStatus.Open
                  ? t("updateClaimNoteLabel", { ns: "us2", defaultValue: "Update claim note" })
                  : t("claimNeedLabel", { ns: "us2", defaultValue: "Propose help" })}
              </Button>
            ) : null}
          </View>
        </DetailField>

        <View style={styles.hr} />
        <DetailField title={t("needDescriptionLabel", { ns: "us2", defaultValue: "Description" })} titleOnOwnLine>
          <InlineHtml
            html={resolvedNeed.description ?? ""}
            baseStyle={styles.bodyText}
            emptyFallback={t("needDescriptionEmpty", { ns: "us2", defaultValue: "No description yet." })}
          />
        </DetailField>

        <View style={styles.hr} />
        <DetailField title={t("needTokenAmountLabel", { ns: "us2", defaultValue: "Tope amount" })}>
          {resolvedNeed.proposedTokenAmount !== null && <TokenAmount amount={resolvedNeed.proposedTokenAmount} size={28} />}
        </DetailField>

        <View style={styles.hr} />
        <DetailField title={t("needIntensityLabel", { ns: "us2", defaultValue: "Intensity" })}>
          <Text variant="bodyMedium">{t(intensityMeta.key, { ns: "us2", defaultValue: intensityMeta.defaultValue })}</Text>
        </DetailField>

        {requirements.length > 0 ? (
          <>
            <View style={styles.hr} />
            <DetailField title={t("needNatureLabel", { ns: "us2", defaultValue: "Need nature" })} titleOnOwnLine>
              <View style={styles.chipsWrap}>{requirements.map((label) => <NeedInfoChip key={label}>{label}</NeedInfoChip>)}</View>
            </DetailField>
          </>
        ) : null}

        {resolvedNeed.requiredCompetenceText ? (
          <>
            <View style={styles.hr} />
            <DetailField title={t("requiredCompetenceTextLabel", { ns: "us2", defaultValue: "Required competence" })} titleOnOwnLine>
              <Text variant="bodyMedium" style={styles.bodyText}>{resolvedNeed.requiredCompetenceText}</Text>
            </DetailField>
          </>
        ) : null}

        {resolvedNeed.requiredToolingText ? (
          <>
            <View style={styles.hr} />
            <DetailField title={t("requiredToolingTextLabel", { ns: "us2", defaultValue: "Required tooling" })} titleOnOwnLine>
              <Text variant="bodyMedium" style={styles.bodyText}>{resolvedNeed.requiredToolingText}</Text>
            </DetailField>
          </>
        ) : null}

        {resolvedNeed.requiredPeopleCount ? (
          <>
            <View style={styles.hr} />
            <DetailField title={t("requiredPeopleCountLabel", { ns: "us2", defaultValue: "Required people count" })}>
              <Text variant="bodyMedium">{resolvedNeed.requiredPeopleCount}</Text>
            </DetailField>
          </>
        ) : null}
        <View style={styles.hr} />
        <DetailField title={t("needExpiresAtLabel", { ns: "us2", defaultValue: "Expiration" })}>
          <Text variant="bodyMedium">{formatDate(resolvedNeed.expiresAt ?? null, i18n.language) || t("noDateLabel", { defaultValue: "No date" })}</Text>
        </DetailField>

        <View style={styles.hr} />
        <DetailField title={t("needLocationLabel", { ns: "us2", defaultValue: "Location" })} titleOnOwnLine>
          <ListingLocation
            address={resolvedNeed.location?.label}
            latitude={resolvedNeed.location?.latitude}
            longitude={resolvedNeed.location?.longitude}
            currentAccountId={currentAccountId}
          />
        </DetailField>

        <Text variant="bodySmall" style={styles.publishedText}>
          {t("publishedAtLabel", { defaultValue: "Published" })} {formatDate(resolvedNeed.createdAt, i18n.language) || "-"}
          {isViewerOwner ? ` · ${t("yourNeedLabel", { ns: "us2", defaultValue: "Your need" })}` : ""}
        </Text>
      </View>

      <Modal visible={Boolean(focusedImageUrl)} transparent animationType="fade" onRequestClose={() => setFocusedImageUrl(null)}>
        <View style={styles.focusedImageOverlay}>
          <IconButton icon="close" mode="contained" style={styles.closeFocusedImageButton} onPress={() => setFocusedImageUrl(null)} accessibilityLabel={t("closeLabel", { defaultValue: "Close" })} />
          {focusedImageUrl ? <Image source={{ uri: focusedImageUrl }} style={styles.focusedImage} resizeMode="contain" /> : null}
        </View>
      </Modal>

      <ListingAuthPrompt visible={authPromptVisible} destination={{ kind: "need", id: needId }} onDismiss={() => setAuthPromptVisible(false)} />

      <ThemedDialog
        visible={claimDialogVisible}
        title={existingClaim
          ? t("updateClaimDialogTitle", { ns: "us2", defaultValue: "Update your claim" })
          : t("claimDialogTitle", { ns: "us2", defaultValue: "Claim this need" })}
        onDismiss={() => {
          if (!claimSubmitting) setClaimDialogVisible(false);
        }}
        content={(
          <View style={styles.claimDialogContent}>
            <FormTextInput
              label={t("claimDialogOptionalMessage", { ns: "us2", defaultValue: "Optional message" })}
              placeholder={t("claimDialogPlaceholder", { ns: "us2", defaultValue: "Explain how you can help" })}
              value={claimMessage}
              onChangeText={(value) => {
                setClaimMessage(value);
                setClaimErrorMessage(null);
              }}
              multiline
            />
            {claimErrorMessage ? <Text style={styles.claimErrorText}>{claimErrorMessage}</Text> : null}
          </View>
        )}
        actions={[
          <Button key="cancel" onPress={() => setClaimDialogVisible(false)} disabled={claimSubmitting}>
            {t("cancelLabel", { ns: "common", defaultValue: "Cancel" })}
          </Button>,
          <Button key="submit" mode="contained" onPress={handleSubmitClaim} loading={claimSubmitting} disabled={claimSubmitting}>
            {existingClaim
              ? t("claimDialogSave", { ns: "us2", defaultValue: "Save claim" })
              : t("claimDialogSubmit", { ns: "us2", defaultValue: "Submit claim" })}
          </Button>
        ]}
        testID="need-claim-dialog"
      />

      <Snackbar visible={claimSuccessVisible} onDismiss={() => setClaimSuccessVisible(false)}>
        {t("claimSuccessMessage", { ns: "us2", defaultValue: "Your claim has been submitted." })}
      </Snackbar>
      </ScrollView>
    </View>
    </EdgeSwipeBack>
  );
}

const styles = StyleSheet.create({
  stateRoot: { flex: 1, backgroundColor: "#ffffff", paddingHorizontal: 10, paddingTop: 6, paddingBottom: 24 },
  stateBody: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  stateText: { textAlign: "center", fontFamily: appFontFamilies.general },
  root: { flex: 1, backgroundColor: "#ffffff" },
  content: { paddingHorizontal: 10, paddingTop: 6, paddingBottom: 24 },
  backHeader: { paddingHorizontal: 10, paddingTop: 6 },
  contentBelowHeader: { paddingTop: 0 },
  bodyContent: { marginTop: 4, gap: 10 },
  galleryFrame: { position: "relative" },
  gallerySlide: { alignItems: "center", justifyContent: "center" },
  needImage: { borderRadius: IMAGE_BORDER_RADIUS, backgroundColor: "#ffffff" },
  creatorRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  creatorNameZone: { flex: 1 },
  claimButton: { flexShrink: 1 },
  creatorNameText: { color: designTokens.colors.primary, textDecorationLine: "underline", fontFamily: appFontFamilies.general },
  hr: { height: 2, backgroundColor: designTokens.colors.primaryContainer },
  fieldOwnLine: { gap: 6 },
  fieldInline: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  fieldTitle: { color: "#000000", fontFamily: appFontFamilies.altGeneral, textTransform: "uppercase", letterSpacing: 0.4 },
  fieldInlineContent: { flex: 1 },
  bodyText: { color: "#000000", fontFamily: appFontFamilies.general },
  listingTitle: {
    color: "#000000",
    fontFamily: appFontFamilies.title,
    fontSize: 26,
    lineHeight: 32,
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  infoChip: { backgroundColor: designTokens.colors.primaryContainer, marginRight: 4, marginBottom: 4 },
  infoChipText: { textTransform: "uppercase", fontFamily: appFontFamilies.general },
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 2 },
  imageDotsRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  imageDot: { width: 7, height: 7, borderRadius: 999, backgroundColor: "#d9d9d9" },
  imageDotActive: { backgroundColor: designTokens.colors.primary },
  publishedText: { alignSelf: "flex-end", color: designTokens.colors.primary, fontFamily: appFontFamilies.general },
  claimDialogContent: { gap: designTokens.spacing.md, paddingTop: designTokens.spacing.sm },
  claimErrorText: { color: "#d32f2f", fontFamily: appFontFamilies.general },
  focusedImageOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.9)", justifyContent: "center", alignItems: "center", padding: 12 },
  closeFocusedImageButton: { position: "absolute", right: 12, top: 40 },
  focusedImage: { width: "100%", height: "78%" }
});