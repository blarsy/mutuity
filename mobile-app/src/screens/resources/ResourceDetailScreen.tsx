import React, { useCallback, useEffect, useRef, useState } from "react";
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
import { Banner, Chip, Icon, IconButton, Snackbar, Text } from "react-native-paper";

import { AppButton as Button } from "../../components/primitives/AppButton";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import ChatIcon from "../../assets/img/CHAT.svg";

import { NavigationBackHeader, FormTextInput, ThemedDialog } from "../../components/primitives";
import { EdgeSwipeBack } from "../../components/primitives/EdgeSwipeBack";
import { TokenAmount } from "../../components/TokenAmount";
import { TokenBalanceInfo } from "../../components/contribution/TokenBalanceInfo";
import { InlineHtml } from "../../components/InlineHtml";
import { ListingLocation } from "../../components/ListingLocation";
import { ListingAuthPrompt } from "../../components/ListingAuthPrompt";
import { ListingCampaignBadge } from "../../components/ListingCampaignBadge";
import { submitResourceBid } from "../../services/graphql/bids";
import { useTokenBalance } from "../../services/realtime/useTokenBalance";
import { fetchPublicResourceWithState, type ResourceDetailItem } from "../../services/graphql/resources";
import type { PublicState } from "../../services/graphql/publicDeletionState";
import type { ListingCampaign } from "../../services/graphql/listingCampaign";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";
import { CampaignPublicInfoScreen } from "../campaigns/CampaignPublicInfoScreen";


const IMAGE_BORDER_RADIUS = 12;
interface ResourceDetailScreenProps {
  resourceId: string;
  resource?: ResourceDetailItem | null;
  loading?: boolean;
  errorMessage?: string | null;
  currentAccountId?: string | null;
  /** Optional public campaign for isolated stories/tests; null means none. */
  campaignBadge?: ListingCampaign | null;
  /** Optional balance for isolated stories/tests; null means unknown. */
  tokenBalance?: number | null;
  onBack?: () => void;
  onOpenCreatorAccount?: (accountId: string) => void;
  onOpenResourceChat?: (resource: ResourceDetailItem) => void;
  onRetry?: () => void;
}

interface DetailFieldProps {
  title: string;
  titleOnOwnLine?: boolean;
  children: React.ReactNode;
}

function DetailField({ title, titleOnOwnLine = false, children }: DetailFieldProps): React.JSX.Element {
  if (titleOnOwnLine) {
    return (
      <View style={styles.fieldOwnLine}>
        <Text variant="labelLarge" style={styles.fieldTitle}>{title}</Text>
        {children}
      </View>
    );
  }

  return (
    <View style={styles.fieldInline}>
      <Text variant="labelLarge" style={styles.fieldTitle}>{title}</Text>
      <View style={styles.fieldInlineContent}>{children}</View>
    </View>
  );
}

function ResourceInfoChip({ children }: { children: React.ReactNode }): React.JSX.Element {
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
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(date);
}

function formatRelative(value: string | null, t: TFunction): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const deltaMs = date.getTime() - Date.now();
  const deltaMinutes = Math.round(deltaMs / (60 * 1000));
  const absoluteMinutes = Math.abs(deltaMinutes);

  if (absoluteMinutes < 60) {
    return deltaMinutes >= 0
      ? t("relativeTimeInMinutes", { value: absoluteMinutes, defaultValue: "in {{value}} min" })
      : t("relativeTimeMinutesAgo", { value: absoluteMinutes, defaultValue: "{{value}} min ago" });
  }

  const deltaHours = Math.round(deltaMinutes / 60);
  const absoluteHours = Math.abs(deltaHours);
  if (absoluteHours < 24) {
    return deltaHours >= 0
      ? t("relativeTimeInHours", { value: absoluteHours, defaultValue: "in {{value}} h" })
      : t("relativeTimeHoursAgo", { value: absoluteHours, defaultValue: "{{value}} h ago" });
  }

  const deltaDays = Math.round(deltaHours / 24);
  const absoluteDays = Math.abs(deltaDays);
  return deltaDays >= 0
    ? t("relativeTimeInDays", { count: absoluteDays, defaultValue_one: "in {{count}} day", defaultValue_other: "in {{count}} days" })
    : t("relativeTimeDaysAgo", { count: absoluteDays, defaultValue_one: "{{count}} day ago", defaultValue_other: "{{count}} days ago" });
}

function isExpired(value: string | null): boolean {
  if (!value) {
    return false;
  }

  const expiration = new Date(value);
  if (Number.isNaN(expiration.getTime())) {
    return false;
  }

  return expiration.getTime() <= Date.now();
}

export function ResourceDetailScreen(props: ResourceDetailScreenProps): React.JSX.Element {
  return <ResourceDetailScreenContent key={JSON.stringify([props.resourceId, props.currentAccountId ?? null])} {...props} />;
}

function ResourceDetailScreenContent({
  resourceId,
  resource,
  loading = false,
  errorMessage = null,
  currentAccountId = null,
  campaignBadge,
  tokenBalance,
  onBack,
  onOpenCreatorAccount,
  onOpenResourceChat,
  onRetry
}: ResourceDetailScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [remote, setRemote] = useState<{ id: string; viewer: string | null; status: "loading" | "error" | "ready"; resource: ResourceDetailItem | null; state: PublicState | null } | null>(null);
  const requestVersion = useRef(0);
  const [focusedImageUrl, setFocusedImageUrl] = useState<string | null>(null);
  const [openedCampaignId, setOpenedCampaignId] = useState<string | null>(null);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [swipedToEnd, setSwipedToEnd] = useState(false);
  const [bidDialogVisible, setBidDialogVisible] = useState(false);
  const [authPromptVisible, setAuthPromptVisible] = useState(false);
  const [bidAmountValue, setBidAmountValue] = useState("");
  const [bidValidHoursValue, setBidValidHoursValue] = useState("12");
  const [bidMessageValue, setBidMessageValue] = useState("");
  const [bidErrorMessage, setBidErrorMessage] = useState<string | null>(null);
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [bidSuccessVisible, setBidSuccessVisible] = useState(false);
  const balanceState = useTokenBalance(currentAccountId, bidDialogVisible && tokenBalance === undefined && Boolean(currentAccountId));
  const currentTokenBalance = tokenBalance !== undefined ? tokenBalance : balanceState.balance;
  const loadingTokenBalance = tokenBalance === undefined && balanceState.loading;

  const hasInjectedResource = resource !== undefined;

  const loadResource = useCallback(async () => {
    if (hasInjectedResource) {
      return;
    }

    const version = ++requestVersion.current;
    setRemote({ id: resourceId, viewer: currentAccountId, status: "loading", resource: null, state: null });

    try {
      const result = await fetchPublicResourceWithState(resourceId, currentAccountId);
      if (version !== requestVersion.current) return;
      setRemote({ id: resourceId, viewer: currentAccountId, status: "ready", resource: result.resource, state: result.state });
    } catch {
      if (version === requestVersion.current) {
        setRemote({ id: resourceId, viewer: currentAccountId, status: "error", resource: null, state: null });
      }
    }
  }, [currentAccountId, hasInjectedResource, resourceId]);

  useEffect(() => {
    void loadResource();
    return () => { requestVersion.current += 1; };
  }, [loadResource]);

  const currentRemote = remote?.id === resourceId && remote.viewer === currentAccountId ? remote : null;
  const detail = hasInjectedResource ? resource : currentRemote?.resource;
  const isDetailOwner = Boolean(currentAccountId && detail?.creatorAccountId === currentAccountId);
  const visible = hasInjectedResource
    ? detail?.isActive || isDetailOwner
    : currentRemote?.state === "DELETED" ? isDetailOwner
      : currentRemote?.state === "ACTIVE" && (isDetailOwner || (detail?.isActive && !isExpired(detail.expiresAt)));
  const resolvedResource = detail?.id === resourceId && visible ? detail : null;
  const resolvedLoading = loading || (!hasInjectedResource && (!currentRemote || currentRemote.status === "loading"));
  const resolvedErrorMessage = errorMessage ?? (!hasInjectedResource && currentRemote?.status === "error"
    ? t("resourceLoadError", { defaultValue: "We could not load this resource." }) : null);
  const expirationDateLabel = formatDate(resolvedResource?.expiresAt ?? null, i18n.language);
  const expirationRelativeLabel = formatRelative(resolvedResource?.expiresAt ?? null, t);
  const isViewerOwner = Boolean(currentAccountId && resolvedResource?.creatorAccountId === currentAccountId);
  const hasTokenAmount = typeof resolvedResource?.defaultTokenAmount === "number" && resolvedResource.defaultTokenAmount > 0;
  const images = resolvedResource?.imageUrls ?? [];
  const hasMultipleImages = images.length > 1;

  useEffect(() => {
    setCurrentImageIndex(0);
    setSwipedToEnd(false);
  }, [resolvedResource?.id]);

  const windowDimension = Dimensions.get("window");
  const viewportWidth = Math.max(0, windowDimension.width - 20);
  const viewportHeight = Math.min(380, Math.max(220, Math.round(windowDimension.height * 0.35)));
  const absoluteMaxImgSize = windowDimension.width >= 1024 ? 500 : windowDimension.width >= 768 ? 400 : 300;
  const imageSize = Math.min(absoluteMaxImgSize, Math.min(viewportWidth, viewportHeight));
  const openBidDialog = (): void => {
    if (!currentAccountId) {
      setAuthPromptVisible(true);
      return;
    }
    if (!resolvedResource) {
      return;
    }

    setBidAmountValue(
      typeof resolvedResource.defaultTokenAmount === "number" && resolvedResource.defaultTokenAmount > 0
        ? String(resolvedResource.defaultTokenAmount)
        : ""
    );
    setBidValidHoursValue("12");
    setBidMessageValue("");
    setBidErrorMessage(null);
    setBidDialogVisible(true);
  };

  const closeBidDialog = (): void => {
    setBidDialogVisible(false);
    setBidErrorMessage(null);
    setBidSubmitting(false);
  };

  const handleSubmitBid = (): void => {
    if (!resolvedResource || !resolvedResource.isActive || isExpired(resolvedResource.expiresAt)) {
      setBidDialogVisible(false);
      return;
    }

    if (!currentAccountId) {
      setBidErrorMessage(t("bidSignInRequired", { defaultValue: "Sign in to send a bid." }));
      return;
    }

    const parsedAmount = Number.parseInt(bidAmountValue.trim(), 10);
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      setBidErrorMessage(t("bidInvalidAmountLabel", { defaultValue: "Enter a valid Tope amount." }));
      return;
    }

    const parsedValidHours = Number.parseInt(bidValidHoursValue.trim(), 10);
    if (!Number.isInteger(parsedValidHours) || parsedValidHours < 1 || parsedValidHours > 48) {
      setBidErrorMessage(t("bidInvalidHoursLabel", { defaultValue: "Validity must be between 1 and 48 hours." }));
      return;
    }

    if (typeof currentTokenBalance === "number" && parsedAmount > currentTokenBalance) {
      setBidErrorMessage(
        t("bidInsufficientTokensLabel", {
          defaultValue: "You cannot send more than your balance ({{max}}).",
          max: currentTokenBalance
        })
      );
      return;
    }

    setBidSubmitting(true);
    setBidErrorMessage(null);

    void submitResourceBid({
      resourceId: resolvedResource.id,
      proposedTokenAmount: parsedAmount,
      validHours: parsedValidHours,
      message: bidMessageValue.trim() ? bidMessageValue.trim() : null
    })
      .then(() => {
        closeBidDialog();
        setBidSuccessVisible(true);
      })
      .catch((error: unknown) => {
        logUserActionError("resource-bid-failed", error);
        setBidErrorMessage(t("bidSubmitErrorLabel", { defaultValue: "We could not send your bid." }));
      })
      .finally(() => {
        setBidSubmitting(false);
      });
  };

  const handleImageScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    if (!hasMultipleImages) {
      return;
    }

    const page = Math.round(event.nativeEvent.contentOffset.x / viewportWidth);
    const safePage = Math.max(0, Math.min(images.length - 1, page));
    setCurrentImageIndex(safePage);
    if (safePage >= images.length - 1) {
      setSwipedToEnd(true);
    }
  };

  if (openedCampaignId) {
    return <CampaignPublicInfoScreen campaignId={openedCampaignId} currentAccountId={currentAccountId} onBack={() => setOpenedCampaignId(null)} />;
  }

  if (resolvedLoading) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <View style={styles.stateRoot}>
        <NavigationBackHeader
          onBack={onBack}
          accessibilityLabel={t("backLabel", { defaultValue: "Back" })}
        />
        <View style={styles.stateBody}>
          <ActivityIndicator size="large" />
          <Text variant="bodyMedium" style={styles.stateText}>
            {t("loading", { defaultValue: "Loading..." })}
          </Text>
        </View>
      </View>
      </EdgeSwipeBack>
    );
  }

  if (resolvedErrorMessage) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <View style={styles.stateRoot}>
        <NavigationBackHeader
          onBack={onBack}
          accessibilityLabel={t("backLabel", { defaultValue: "Back" })}
        />
        <View style={styles.stateBody}>
          <Text accessibilityRole="alert" variant="bodyMedium" style={styles.stateText}>
            {resolvedErrorMessage}
          </Text>
          <IconButton
            accessibilityLabel={t("retry", { defaultValue: "Retry" })}
            icon="refresh"
            onPress={() => {
              if (onRetry) {
                onRetry();
                return;
              }

              void loadResource();
            }}
          />
        </View>
      </View>
      </EdgeSwipeBack>
    );
  }

  if (!resolvedResource) {
    return (
      <EdgeSwipeBack onBack={onBack}>
      <View style={styles.stateRoot}>
        <NavigationBackHeader
          onBack={onBack}
          accessibilityLabel={t("backLabel", { defaultValue: "Back" })}
        />
        <View style={styles.stateBody}>
          <Text accessibilityRole="alert" variant="bodyMedium" style={styles.stateText}>
            {!hasInjectedResource && currentRemote?.state === "DELETED"
              ? t("listingDeletedLabel", { defaultValue: "This listing has been deleted." })
              : t("resourceNotAvailableLabel", { defaultValue: "This resource is not available anymore." })}
          </Text>
        </View>
      </View>
      </EdgeSwipeBack>
    );
  }

  return (
    <EdgeSwipeBack onBack={onBack} enabled={!authPromptVisible && !bidDialogVisible && !focusedImageUrl}>
    <View style={styles.root}>
      {onBack ? (
        <View style={styles.backHeader}>
          <NavigationBackHeader
            onBack={onBack}
            accessibilityLabel={t("backLabel", { defaultValue: "Back" })}
          />
        </View>
      ) : null}
      <ScrollView testID="resource-detail-scroll" contentContainerStyle={[styles.content, onBack && styles.contentBelowHeader]}>

      <View style={styles.bodyContent}>
      <Text accessibilityRole="header" variant="bodyMedium" style={styles.listingTitle}>{resolvedResource.title}</Text>

      {!resolvedResource.isActive ? (
        <Banner
          elevation={0}
          style={styles.banner}
          icon={() => <Icon size={24} source="trash-can-outline" />}
          visible
        >
          <Text variant="bodySmall">
            {t("resourceInactiveLabel", { defaultValue: "This resource is archived and shown for context." })}
          </Text>
        </Banner>
      ) : null}

      {resolvedResource.isActive && isExpired(resolvedResource.expiresAt) ? (
        <Banner
          elevation={0}
          style={styles.banner}
          icon={() => <Icon size={24} source="timer-off-outline" />}
          visible
        >
          <Text variant="bodySmall">
            {t("resourceExpiredLabel", {
              defaultValue: "This resource expired on {{date}}.",
              date: expirationDateLabel || "-"
            })}
          </Text>
        </Banner>
      ) : null}

      {images.length > 0 ? (
        <View style={[styles.galleryFrame, { height: viewportHeight }]}> 
          <ListingCampaignBadge kind="resource" listingId={resolvedResource.id} onOpenCampaign={setOpenedCampaignId} {...(campaignBadge !== undefined ? { campaign: campaignBadge } : {})} />
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={handleImageScrollEnd}
            contentContainerStyle={styles.galleryContent}
          >
            {images.map((imageUrl, index) => (
              <View key={`${resolvedResource.id}-${index}`} style={[styles.gallerySlide, { width: viewportWidth }]}> 
                <Pressable onPress={() => setFocusedImageUrl(imageUrl)} style={styles.galleryImagePressable}>
                  <Image
                    source={{ uri: imageUrl }}
                    style={[styles.resourceImage, { width: imageSize, height: imageSize }]}
                  />
                </Pressable>
              </View>
            ))}
          </ScrollView>
          {hasMultipleImages && currentImageIndex < images.length - 1 ? (
            <View style={styles.swipeHintZone} pointerEvents="none">
              <Icon source="gesture-swipe-left" size={36} />
            </View>
          ) : null}
        </View>
      ) : null}

      <DetailField title={t("broughtByLabel", { defaultValue: "Brought by" })} titleOnOwnLine>
        <View style={styles.creatorRow}>
          <View style={styles.creatorNameZone}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (onOpenCreatorAccount) {
                  onOpenCreatorAccount(resolvedResource.creatorAccountId);
                }
              }}
            >
              <Text variant="bodyMedium" style={styles.creatorNameText}>{resolvedResource.creatorDisplayName}</Text>
            </Pressable>
          </View>
          {!isViewerOwner && (!currentAccountId || onOpenResourceChat) ? (
            <IconButton
              icon={() => <ChatIcon width={26} height={26} />}
              size={22}
              onPress={() => {
                if (!currentAccountId) {
                  setAuthPromptVisible(true);
                  return;
                }
                onOpenResourceChat?.(resolvedResource);
              }}
              accessibilityLabel={t("chatLabel", { defaultValue: "Chat" })}
            />
          ) : null}
          {!isViewerOwner && resolvedResource.canBeExchanged ? (
            <Button mode="contained" onPress={openBidDialog}>
              {t("makeOfferLabel", { defaultValue: "Make an offer" })}
            </Button>
          ) : null}
          {images.length === 0 ? <ListingCampaignBadge kind="resource" listingId={resolvedResource.id} onOpenCampaign={setOpenedCampaignId} {...(campaignBadge !== undefined ? { campaign: campaignBadge } : {})} /> : null}
        </View>
      </DetailField>

      <View style={styles.hr} />

      <DetailField title={t("descriptionLabel", { defaultValue: "Description" })} titleOnOwnLine>
        <InlineHtml
          html={resolvedResource.description ?? ""}
          baseStyle={styles.bodyText}
          emptyFallback={t("resourceDescriptionEmpty", { defaultValue: "No description provided." })}
        />
      </DetailField>

      <View style={styles.hr} />

      <DetailField title={t("expirationLabel", { defaultValue: "Expiration" })}>
        <View style={styles.expirationColumn}>
          <Text variant="bodyMedium">{expirationRelativeLabel || t("noDateLabel", { defaultValue: "No date" })}</Text>
          {expirationDateLabel ? <Text variant="bodyMedium">{expirationDateLabel}</Text> : null}
        </View>
      </DetailField>

      <View style={styles.hr} />

      {hasTokenAmount ? (
        <>
          <DetailField title={t("referenceTokenAmountLabel", { defaultValue: "Reference Tope amount" })}>
            <TokenAmount amount={resolvedResource.defaultTokenAmount ?? 0} size={28} />
          </DetailField>
          <View style={styles.hr} />
        </>
      ) : null}

      <DetailField title={t("addressLabel", { defaultValue: "Address" })} titleOnOwnLine>
        <View style={styles.addressColumn}>
          <ListingLocation
            address={resolvedResource.locationLabel}
            latitude={resolvedResource.latitude}
            longitude={resolvedResource.longitude}
            currentAccountId={currentAccountId}
          />
        </View>
      </DetailField>

      <View style={styles.hr} />

      <DetailField title={t("natureLabel", { defaultValue: "Nature" })} titleOnOwnLine>
        <View style={styles.chipsWrap}>
          {resolvedResource.isProduct ? <ResourceInfoChip>{t("isProductLabel", { defaultValue: "Product" })}</ResourceInfoChip> : null}
          {resolvedResource.isService ? <ResourceInfoChip>{t("isServiceLabel", { defaultValue: "Service" })}</ResourceInfoChip> : null}
        </View>
      </DetailField>

      <View style={styles.hr} />

      {resolvedResource.categoryLabels.length > 0 ? (
        <>
          <DetailField title={t("resourceCategoriesLabel", { defaultValue: "Categories" })} titleOnOwnLine>
            <View style={styles.chipsWrap}>
              {resolvedResource.categoryLabels.map((categoryLabel) => (
                <ResourceInfoChip key={`${resolvedResource.id}-${categoryLabel}`}>{categoryLabel}</ResourceInfoChip>
              ))}
            </View>
          </DetailField>
          <View style={styles.hr} />
        </>
      ) : null}

      <DetailField title={t("transportLabel", { defaultValue: "Transport" })} titleOnOwnLine>
        <View style={styles.chipsWrap}>
          {resolvedResource.canBeTakenAway ? (
            <ResourceInfoChip>
              {t(resolvedResource.isProduct ? "canBeTakenAwayLabel" : "onSiteLabel", {
                defaultValue: resolvedResource.isProduct ? "Pickup" : "On-site"
              })}
            </ResourceInfoChip>
          ) : null}
          {resolvedResource.canBeDelivered ? (
            <ResourceInfoChip>
              {t(resolvedResource.isProduct ? "canBeDeliveredLabel" : "placeToBeAgreedLabel", {
                defaultValue: resolvedResource.isProduct ? "Delivery" : "Place to be agreed"
              })}
            </ResourceInfoChip>
          ) : null}
        </View>
      </DetailField>

      <View style={styles.hr} />

      <DetailField title={t("typeLabel", { defaultValue: "Type" })} titleOnOwnLine>
        <View style={styles.chipsWrap}>
          {resolvedResource.canBeGifted ? <ResourceInfoChip>{t("canBeGiftedLabel", { defaultValue: "Gift" })}</ResourceInfoChip> : null}
          {resolvedResource.canBeExchanged ? <ResourceInfoChip>{t("canBeExchangedLabel", { defaultValue: "Exchange" })}</ResourceInfoChip> : null}
        </View>
      </DetailField>

      <View style={styles.hr} />

      <Modal
        visible={Boolean(focusedImageUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setFocusedImageUrl(null)}
      >
        <View style={styles.focusedImageOverlay}>
          <IconButton
            icon="close"
            size={28}
            mode="contained"
            onPress={() => setFocusedImageUrl(null)}
            style={styles.closeFocusedImageButton}
            accessibilityLabel={t("closeLabel", { defaultValue: "Close" })}
          />
          {focusedImageUrl ? (
            <Image source={{ uri: focusedImageUrl }} style={styles.focusedImage} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>

      {hasMultipleImages ? (
        <View style={styles.imageDotsRow}>
          {images.map((_, index) => (
            <View
              key={`${resolvedResource.id}-dot-${index}`}
              style={[styles.imageDot, index === currentImageIndex ? styles.imageDotActive : null]}
            />
          ))}
        </View>
      ) : null}

      <ListingAuthPrompt visible={authPromptVisible} destination={{ kind: "resource", id: resourceId }} onDismiss={() => setAuthPromptVisible(false)} />

      <ThemedDialog
        visible={bidDialogVisible}
        title={t("createBidDialogTitle", { defaultValue: "Create bid" })}
        onDismiss={closeBidDialog}
        content={(
          <View style={styles.bidDialogContent}>
            <View testID="bid-token-amount-group" style={styles.bidAmountGroup}>
              <Text style={styles.bidAmountLabel}>
                {t("amountOfTokenLabel", { defaultValue: "Tope amount" })}
              </Text>
              <FormTextInput
                accessibilityLabel={t("amountOfTokenLabel", { defaultValue: "Tope amount" })}
                style={styles.bidAmountInput}
                contentStyle={styles.bidAmountInputContent}
                value={bidAmountValue}
                onChangeText={(value) => {
                  setBidAmountValue(value);
                  setBidErrorMessage(null);
                }}
                keyboardType="number-pad"
              />
              <TokenBalanceInfo
                balance={currentTokenBalance}
                loading={loadingTokenBalance}
                error={tokenBalance === undefined ? balanceState.error : null}
                testID="bid-token-balance"
                textStyle={styles.bidBalanceText}
              />
            </View>

            <FormTextInput
              label={t("hoursValidLabel", { defaultValue: "Valid for (hours)" })}
              accessibilityLabel={t("hoursValidLabel", { defaultValue: "Valid for (hours)" })}
              value={bidValidHoursValue}
              onChangeText={(value) => {
                setBidValidHoursValue(value);
                setBidErrorMessage(null);
              }}
              keyboardType="number-pad"
            />

            <FormTextInput
              label={t("bidMessageLabel", { defaultValue: "Message (optional)" })}
              accessibilityLabel={t("bidMessageLabel", { defaultValue: "Message (optional)" })}
              value={bidMessageValue}
              onChangeText={(value) => {
                setBidMessageValue(value);
                setBidErrorMessage(null);
              }}
              multiline
            />

            {bidErrorMessage ? (
              <Text variant="bodySmall" style={styles.bidDialogErrorText}>
                {bidErrorMessage}
              </Text>
            ) : null}
          </View>
        )}
        actions={[
          <Button key="cancel" mode="outlined" onPress={closeBidDialog} disabled={bidSubmitting}>
            {t("cancelLabel", { defaultValue: "Cancel" })}
          </Button>,
          <Button key="submit" mode="contained" onPress={handleSubmitBid} loading={bidSubmitting} disabled={bidSubmitting}>
            {t("sendBidLabel", { defaultValue: "Send bid" })}
          </Button>
        ]}
      />

      <Snackbar visible={bidSuccessVisible} onDismiss={() => setBidSuccessVisible(false)}>
        {t("bidCreationSuccessMessage", { defaultValue: "Your bid has been sent." })}
      </Snackbar>
      </View>
      </ScrollView>
    </View>
    </EdgeSwipeBack>
  );
}

const styles = StyleSheet.create({
  stateRoot: {
    flex: 1,
    backgroundColor: "#ffffff",
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 24
  },
  stateBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12
  },
  stateText: {
    textAlign: "center",
    fontFamily: appFontFamilies.general
  },
  root: {
    flex: 1,
    backgroundColor: "#ffffff"
  },
  content: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 24
  },
  backHeader: {
    paddingHorizontal: 10,
    paddingTop: 6
  },
  contentBelowHeader: {
    paddingTop: 0
  },
  bodyContent: {
    marginTop: 4,
    gap: 10
  },
  banner: {
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: IMAGE_BORDER_RADIUS,
    marginBottom: 4
  },
  singleImageZone: {
    alignItems: "center",
    marginBottom: 10
  },
  galleryFrame: {
    //marginBottom: 10,
    position: "relative"
  },
  galleryContent: {
    alignItems: "center"
  },
  gallerySlide: {
    alignItems: "center",
    justifyContent: "center"
  },
  galleryImagePressable: {
    alignItems: "center",
    justifyContent: "center"
  },
  swipeHintZone: {
    position: "absolute",
    right: 2,
    top: "50%",
    marginTop: -18
  },
  multiImageRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
    gap: 8
  },
  swipeHintPlaceholder: {
    width: 36,
    height: 36
  },
  resourceImage: {
    borderRadius: IMAGE_BORDER_RADIUS,
    backgroundColor: "#ffffff"
  },
  creatorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4
  },
  creatorNameZone: {
    flex: 1
  },
  creatorNameText: {
    color: designTokens.colors.primary,
    textDecorationLine: "underline",
    fontFamily: appFontFamilies.general
  },
  hr: {
    height: 2,
    backgroundColor: designTokens.colors.primaryContainer
  },
  fieldOwnLine: {
    gap: 6
  },
  fieldInline: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8
  },
  fieldTitle: {
    color: "#000000",
    fontFamily: appFontFamilies.altGeneral,
    textTransform: "uppercase",
    letterSpacing: 0.4
  },
  fieldInlineContent: {
    flex: 1
  },
  bodyText: {
    color: "#000000",
    fontFamily: appFontFamilies.general
  },
  listingTitle: {
    color: "#000000",
    fontFamily: appFontFamilies.title,
    fontSize: 26,
    lineHeight: 32,
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  infoChip: {
    backgroundColor: designTokens.colors.primaryContainer,
    marginRight: 4,
    marginBottom: 4
  },
  infoChipText: {
    textTransform: "uppercase",
    fontFamily: appFontFamilies.general
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 2
  },
  expirationColumn: {
    flexDirection: "column",
    gap: 2
  },
  addressColumn: {
    flexDirection: "column",
    gap: 6
  },
  focusedImageOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.9)",
    justifyContent: "center",
    alignItems: "center",
    padding: 12
  },
  closeFocusedImageButton: {
    position: "absolute",
    right: 12,
    top: 40
  },
  focusedImage: {
    width: "100%",
    height: "78%"
  },
  imageDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: -2
  },
  imageDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: "#d9d9d9"
  },
  imageDotActive: {
    backgroundColor: designTokens.colors.primary
  },
  bidDialogContent: {
    gap: 10
  },
  bidAmountGroup: {
    alignSelf: "center",
    width: "100%"
  },
  bidAmountLabel: {
    textAlign: "center"
  },
  bidAmountInput: {
    fontSize: 22
  },
  bidAmountInputContent: {
    textAlign: "center"
  },
  bidBalanceText: {
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center"
  },
  bidDialogInfoText: {
    fontFamily: appFontFamilies.general,
    color: "#000000"
  },
  bidDialogErrorText: {
    color: designTokens.colors.primary,
    fontFamily: appFontFamilies.general
  }
});
