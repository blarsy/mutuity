import React, { useEffect, useMemo, useRef, useState } from "react";
import { logUserActionError } from "../../services/monitoring/logger";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Chip, Divider, Icon, IconButton, Snackbar, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";

import {
  NavigationBackHeader,
  DateTimePickerField,
  FormFieldLabel,
  FormTextInput,
  PickerDialog,
  PicturesField,
  PrimaryButton,
  ProximityLocationEditor,
  type ProximityLocationValue,
  ScreenContainer
} from "../../components/primitives";
import {
  createResourceForAccount,
  fetchResourceCategories,
  resubmitResourceToCampaign,
  type MyResourceItem,
  type ResourceCategoryItem,
  updateResourceById
} from "../../services/graphql/resources";
import { useNetworkStatus } from "../../services/network/useNetworkStatus";
import { CampaignExplainerButton } from "../../components/campaignExplainer/CampaignExplainerButton";
import { fetchLinkableCampaigns, type LinkableCampaignItem } from "../../services/graphql/campaigns";
import { fetchMyProfile } from "../../services/graphql/profile";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";
import { CampaignListingFeedback, useCampaignListingRules } from "../campaigns/CampaignListingFeedback";
import { RichTextField } from "../../components/RichTextField";
import { IntensityAmountField } from "../../components/IntensityAmountField";

export interface EditResourceScreenProps {
  creatorAccountId: string | null;
  initialResource: MyResourceItem | null;
  categories?: ResourceCategoryItem[];
  campaigns?: LinkableCampaignItem[];
  initialCampaignId?: string | null;
  onBack: () => void;
  onSaved: () => void;
  onOpenCampaign?: (campaignId: string) => void;
}

export function EditResourceScreen({
  creatorAccountId,
  initialResource,
  categories: injectedCategories,
  campaigns: injectedCampaigns,
  initialCampaignId,
  onBack,
  onSaved,
  onOpenCampaign
}: EditResourceScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { isConnected, isInternetReachable } = useNetworkStatus();
  const scrollViewRef = useRef<ScrollView>(null);

  const [title, setTitle] = useState(initialResource?.title ?? "");
  const [tokenAmount, setTokenAmount] = useState<number | "">(initialResource?.defaultTokenAmount ?? "");
  const [imageUrls, setImageUrls] = useState<string[]>(initialResource?.imageUrls ?? []);
  const [description, setDescription] = useState(initialResource?.description ?? "");
  const [categories, setCategories] = useState<ResourceCategoryItem[]>(injectedCategories ?? []);
  const [selectedCategoryCodes, setSelectedCategoryCodes] = useState<string[]>(
    initialResource?.categoryCodes.map(String) ?? []
  );
  const [showCategoriesDialog, setShowCategoriesDialog] = useState(false);
  const [campaigns, setCampaigns] = useState<LinkableCampaignItem[]>(injectedCampaigns ?? []);
  const [campaignId, setCampaignId] = useState(initialResource?.campaignId ?? initialCampaignId ?? "");
  const [showCampaignDialog, setShowCampaignDialog] = useState(false);
  const [expiresAt, setExpiresAt] = useState<Date | undefined>(
    initialResource?.expiresAt ? new Date(initialResource.expiresAt) : undefined
  );
  const [natureOptions, setNatureOptions] = useState({
    isProduct: initialResource?.isProduct ?? true,
    isService: initialResource?.isService ?? false
  });
  const [exchangeOptions, setExchangeOptions] = useState({
    canBeGifted: initialResource?.canBeGifted ?? true,
    canBeExchanged: initialResource?.canBeExchanged ?? false
  });
  const [transportOptions, setTransportOptions] = useState({
    canBeTakenAway: initialResource?.canBeTakenAway ?? true,
    canBeDelivered: initialResource?.canBeDelivered ?? false
  });
  const [location, setLocation] = useState<ProximityLocationValue | null>(initialResource?.location ?? null);
  const locationWasManuallyChanged = useRef(false);
  const [saving, setSaving] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const campaignRelation = initialResource?.campaignRelation;
  const campaignRules = useCampaignListingRules(campaignRelation);
  const campaignOptions = campaigns.filter((campaign) =>
    (!campaign.endAt || Date.parse(campaign.endAt) > Date.now()) &&
    (campaignRules.canSwitch || campaign.id === campaignRelation?.campaignId));
  if (campaignRelation?.campaignByCampaignId && !campaignOptions.some((campaign) => campaign.id === campaignRelation.campaignId)) {
    campaignOptions.unshift({ id: campaignRelation.campaignId, ...campaignRelation.campaignByCampaignId });
  }

  const withRequiredMark = (label: string): string => `${label} *`;

  const isOffline = !isConnected || !isInternetReachable;

  useEffect(() => {
    if (initialResource || !creatorAccountId) {
      return;
    }

    let isMounted = true;

    void fetchMyProfile(creatorAccountId)
      .then((profile) => {
        if (isMounted && !locationWasManuallyChanged.current && profile?.location) {
          setLocation(profile.location);
        }
      })
      .catch(() => undefined);

    return () => {
      isMounted = false;
    };
  }, [creatorAccountId, initialResource]);

  const handleLocationChange = (nextLocation: ProximityLocationValue | null): void => {
    locationWasManuallyChanged.current = true;
    setLocation(nextLocation);
  };

  const parsedTokenAmount = useMemo(() => Math.round(Number(tokenAmount)), [tokenAmount]);
  // Keep the existing optional/zero resource amount while bounding the new scale's upper range.
  const isTokenAmountInRange = Number.isFinite(parsedTokenAmount) && parsedTokenAmount >= 0 && parsedTokenAmount <= 20000;
  const tokenAmountError = t("resourceTokenAmountRangeError", { defaultValue: "Enter an amount between 0 and 20,000 Topes." });
  const categoryItems = useMemo(
    () =>
      categories.map((category) => ({
        value: String(category.code),
        label: i18n.language.toLowerCase().startsWith("fr") ? category.labelFr : category.label
      })),
    [categories, i18n.language]
  );

  useEffect(() => {
    if (injectedCategories !== undefined) {
      return;
    }

    let isMounted = true;

    void fetchResourceCategories()
      .then((nextCategories) => {
        if (isMounted) {
          setCategories(nextCategories);
        }
      })
      .catch(() => {
        if (isMounted) {
          setSnackbarMessage(t("resourceCategoriesLoadError", { defaultValue: "We could not load categories." }));
        }
      });

    return () => {
      isMounted = false;
    };
  }, [injectedCategories, t]);

  useEffect(() => {
    if (injectedCampaigns !== undefined) {
      return;
    }

    void fetchLinkableCampaigns()
      .then(setCampaigns)
      .catch(() => {
        setSnackbarMessage(t("campaignsLoadError", { defaultValue: "We could not load campaigns." }));
      });
  }, [injectedCampaigns, t]);

  const validationErrors = useMemo(() => {
    const errors: string[] = [];

    if (!isTokenAmountInRange) {
      errors.push(tokenAmountError);
    }

    if (title.trim().length === 0) {
      errors.push(t("fieldRequired", { defaultValue: "Title is required." }));
    }

    if (selectedCategoryCodes.length === 0) {
      errors.push(t("resourceCategoryRequired", { defaultValue: "Select at least one category." }));
    }

    if (!natureOptions.isProduct && !natureOptions.isService) {
      errors.push(t("natureRequired", { defaultValue: "Select at least one nature." }));
    }

    if (!exchangeOptions.canBeGifted && !exchangeOptions.canBeExchanged) {
      errors.push(t("exchangeTypeRequired", { defaultValue: "Select at least one exchange type." }));
    }

    if (natureOptions.isProduct && !transportOptions.canBeTakenAway && !transportOptions.canBeDelivered) {
      errors.push(t("transportRequired", { defaultValue: "Select at least one transport option." }));
    }

    if (transportOptions.canBeTakenAway && !location?.label?.trim()) {
      errors.push(t("addressRequiredWhenOnSite", { defaultValue: "Address is required for on-site pickup." }));
    }

    return errors;
  }, [isTokenAmountInRange, tokenAmountError, exchangeOptions.canBeExchanged, exchangeOptions.canBeGifted, location?.label, natureOptions.isProduct, natureOptions.isService, selectedCategoryCodes.length, t, transportOptions.canBeDelivered, transportOptions.canBeTakenAway]);

  const handleSave = async (resubmit = false): Promise<void> => {
    setHasAttemptedSubmit(true);

    if (validationErrors.length > 0) {
      return;
    }

    if (isOffline) {
      setSnackbarMessage(t("offlineResourceSaveWarning", { defaultValue: "Saving is unavailable while offline" }));
      return;
    }

    if (!creatorAccountId) {
      setSnackbarMessage(t("resourceLoadMissingAccountError", { defaultValue: "We could not load your resources." }));
      return;
    }

    setSaving(true);

    try {
      if (initialResource?.id) {
        await updateResourceById(initialResource.id, {
          title,
          description,
          defaultTokenAmount: tokenAmount === "" ? null : parsedTokenAmount,
          imageUrls,
          expiresAt: expiresAt?.toISOString() ?? null,
          isProduct: natureOptions.isProduct,
          isService: natureOptions.isService,
          canBeTakenAway: transportOptions.canBeTakenAway,
          canBeDelivered: transportOptions.canBeDelivered,
          canBeExchanged: exchangeOptions.canBeExchanged,
          canBeGifted: exchangeOptions.canBeGifted,
          location: location?.label?.trim() ? location : null,
          categoryCodes: selectedCategoryCodes.map(Number),
          campaignId: campaignId || null
        });
        if (resubmit && campaignRules.canResubmit && campaignId === campaignRelation?.campaignId) {
          await resubmitResourceToCampaign(initialResource.id, campaignId);
        }
      } else {
        await createResourceForAccount(creatorAccountId, {
          title,
          description,
          defaultTokenAmount: tokenAmount === "" ? null : parsedTokenAmount,
          imageUrls,
          expiresAt: expiresAt?.toISOString() ?? null,
          isProduct: natureOptions.isProduct,
          isService: natureOptions.isService,
          canBeTakenAway: transportOptions.canBeTakenAway,
          canBeDelivered: transportOptions.canBeDelivered,
          canBeExchanged: exchangeOptions.canBeExchanged,
          canBeGifted: exchangeOptions.canBeGifted,
          location: location?.label?.trim() ? location : null,
          categoryCodes: selectedCategoryCodes.map(Number),
          campaignId: campaignId || null
        });
      }

      onSaved();
    } catch (error) {
      logUserActionError(initialResource?.id ? "resource-update-failed" : "resource-create-failed", error);
      setSnackbarMessage(t("resourceSaveError", { defaultValue: "Something went wrong" }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer testID="edit-resource-screen" style={styles.root}>
      <NavigationBackHeader
        onBack={onBack}
        accessibilityLabel={t("backToMyHubLabel", { defaultValue: "Back to My Hub" })}
      />

      <ScrollView ref={scrollViewRef} keyboardShouldPersistTaps="handled" style={styles.scroll} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" variant="headlineSmall" style={styles.pageTitle}>
          {initialResource
            ? t("editResourceLabel", { defaultValue: "Edit Resource" })
            : t("addResourceLabel", { defaultValue: "Add Resource" })}
        </Text>

        <PicturesField
          label={t("resourceImagesEditLabel", { defaultValue: "Pictures" })}
          accessibilityLabel={t("resourceImagesEditLabel", { defaultValue: "Edit resource images" })}
          imageUrls={imageUrls}
          onChange={setImageUrls}
          addFromCameraLabel={t("resourceAddPictureFromCameraLabel", { defaultValue: "Take picture" })}
          addFromLibraryLabel={t("resourceAddPictureFromLibraryLabel", { defaultValue: "Add from photos" })}
        />

        <FormTextInput
          label={withRequiredMark(t("resourceTitleEditLabel", { defaultValue: "Title" }))}
          accessibilityLabel={t("resourceTitleEditLabel", { defaultValue: "Title" })}
          value={title}
          onChangeText={setTitle}
        />

        <RichTextField
          label={t("resourceDescriptionEditLabel", { defaultValue: "Description" })}
          accessibilityLabel={t("resourceDescriptionEditLabel", { defaultValue: "Description" })}
          value={description}
          onChange={setDescription}
          scrollViewRef={scrollViewRef}
        />

        <Divider style={styles.divider} />

        <Pressable accessibilityRole="button" onPress={() => setShowCategoriesDialog(true)}>
          <View style={styles.categoryHeader}>
            <View>
              <FormFieldLabel>
                {withRequiredMark(t("categoriesTitle", { defaultValue: "Categories" }))}
              </FormFieldLabel>
              {selectedCategoryCodes.length === 0 &&
                <Text variant="bodySmall" style={styles.categorySubtitle}>
                    {t("noCategoriesSelectedLabel", { defaultValue: "No categories selected" })}
                </Text>
              }
            </View>
            <IconButton icon="chevron-right" size={18} onPress={() => setShowCategoriesDialog(true)} />
          </View>
        </Pressable>

        {selectedCategoryCodes.length > 0 ? (
          <View style={styles.chipsRow}>
            {selectedCategoryCodes.map((categoryCode) => (
              <Chip
                key={categoryCode}
                testID={`selected-resource-category-${categoryCode}`}
                mode="outlined"
                closeIcon="close"
                onClose={() =>
                  setSelectedCategoryCodes((previous) => previous.filter((value) => value !== categoryCode))
                }
              >
                {categoryItems.find((item) => item.value === categoryCode)?.label ?? categoryCode}
              </Chip>
            ))}
          </View>
        ) : null}

        <Divider style={styles.divider} />

        <Pressable accessibilityRole="button" disabled={!campaignRules.canSwitch || saving} onPress={() => setShowCampaignDialog(true)}>
          <View style={styles.categoryHeader}>
            <View>
              <View style={styles.categoryTitleRow}>
                <FormFieldLabel>
                  {t("campaignLabel", { defaultValue: "Campaign (optional)" })}
                </FormFieldLabel>
                <CampaignExplainerButton
                  accessibilityLabel={t("campaignsExplainLabel", { defaultValue: "What is a campaign?" })}
                  testID="campaign-explainer-button"
                />
              </View>
              <Text variant="bodySmall" style={styles.categorySubtitle}>
                {campaignOptions.find((campaign) => campaign.id === campaignId)?.title ??
                  t("noCampaignLabel", { defaultValue: "No campaign" })}
              </Text>
            </View>
            <IconButton icon="chevron-right" size={18} disabled={!campaignRules.canSwitch || saving} onPress={() => setShowCampaignDialog(true)} />
          </View>
        </Pressable>

        <CampaignListingFeedback
          relation={campaignRelation}
          canSwitch={campaignRules.canSwitch}
          canResubmit={campaignRules.canResubmit && campaignId === campaignRelation?.campaignId}
          busy={saving}
          onResubmit={() => void handleSave(true)}
        />

        <Divider style={styles.divider} />

        <FormFieldLabel>
          {t("resourceExchangeValueTitle", { defaultValue: "Suggested exchange value" })}
        </FormFieldLabel>
        <IntensityAmountField
          amountLabel={t("resourcePriceEditLabel", { defaultValue: "Tope amount" })}
          amount={tokenAmount}
          onAmountChange={setTokenAmount}
          allowEmpty
          minimum={0}
          disabled={saving}
          error={hasAttemptedSubmit && !isTokenAmountInRange}
          helperText={tokenAmountError}
        />

        <DateTimePickerField
          label={t("resourceExpirationLabel", { defaultValue: "Expiration" })}
          value={expiresAt}
          onChange={setExpiresAt}
          testID="resource-expiration"
        />
        
        <Divider style={styles.divider} />

        <FormFieldLabel>{withRequiredMark(t("natureLabel", { defaultValue: "Nature" }))}</FormFieldLabel>
        <ToggleRow
          label={t("isProductLabel", { defaultValue: "Product" })}
          value={natureOptions.isProduct}
          onToggle={() => setNatureOptions((previous) => ({ ...previous, isProduct: !previous.isProduct }))}
        />
        <ToggleRow
          label={t("isServiceLabel", { defaultValue: "Service" })}
          value={natureOptions.isService}
          onToggle={() => setNatureOptions((previous) => ({ ...previous, isService: !previous.isService }))}
        />

        <Divider style={styles.divider} />

        <FormFieldLabel>{withRequiredMark(t("exchangeTypeLabel", { defaultValue: "Exchange type" }))}</FormFieldLabel>
        <ToggleRow
          label={t("canBeGiftedLabel", { defaultValue: "Can be gifted" })}
          value={exchangeOptions.canBeGifted}
          onToggle={() => setExchangeOptions((previous) => ({ ...previous, canBeGifted: !previous.canBeGifted }))}
        />
        <ToggleRow
          label={t("canBeExchangedLabel", { defaultValue: "Can be exchanged" })}
          value={exchangeOptions.canBeExchanged}
          onToggle={() => setExchangeOptions((previous) => ({ ...previous, canBeExchanged: !previous.canBeExchanged }))}
        />

        <Divider style={styles.divider} />

        <FormFieldLabel>
          {natureOptions.isProduct
            ? withRequiredMark(t("transportLabel", { defaultValue: "Transport" }))
            : t("transportLabel", { defaultValue: "Transport" })}
        </FormFieldLabel>
        <ToggleRow
          label={t("canBeTakenAwayLabel", { defaultValue: "Can be taken away" })}
          value={transportOptions.canBeTakenAway}
          onToggle={() => setTransportOptions((previous) => ({ ...previous, canBeTakenAway: !previous.canBeTakenAway }))}
        />
        <ToggleRow
          label={t("canBeDeliveredLabel", { defaultValue: "Can be delivered" })}
          value={transportOptions.canBeDelivered}
          onToggle={() => setTransportOptions((previous) => ({ ...previous, canBeDelivered: !previous.canBeDelivered }))}
        />

        <Divider style={styles.divider} />

        <FormFieldLabel>
          {transportOptions.canBeTakenAway
            ? withRequiredMark(t("addressLabel", { defaultValue: "Address" }))
            : t("addressLabel", { defaultValue: "Address" })}
        </FormFieldLabel>
        <ProximityLocationEditor value={location} onChange={handleLocationChange} />

        {hasAttemptedSubmit && validationErrors.length > 0 ? (
          <View style={styles.validationZone}>
            {validationErrors.map((error) => (
              <Text key={error} style={styles.warningText}>
                {error}
              </Text>
            ))}
          </View>
        ) : null}

        {isOffline ? (
          <Text
            accessibilityLabel={t("offlineResourceSaveWarningLabel", {
              defaultValue: "Offline resource save warning"
            })}
            style={styles.warningText}
          >
            {t("offlineResourceSaveWarning", { defaultValue: "Saving is unavailable while offline" })}
          </Text>
        ) : null}
      </ScrollView>

      <View style={styles.saveFooter}>
        <PrimaryButton
          label={t("saveResource", { defaultValue: "Save resource" })}
          accessibilityLabel={t("saveResource", { defaultValue: "Save resource" })}
          onPress={() => void handleSave()}
          loading={saving}
          disabled={saving}
        />
      </View>

      <PickerDialog
        visible={showCategoriesDialog}
        title={t("categoriesTitle", { defaultValue: "Categories" })}
        items={categoryItems}
        selectedValues={selectedCategoryCodes}
        onDismiss={() => setShowCategoriesDialog(false)}
        onChange={setSelectedCategoryCodes}
        testID="resource-categories-dialog"
      />

      <PickerDialog
        visible={showCampaignDialog}
        title={t("campaignLabel", { defaultValue: "Campaign (optional)" })}
        items={[
          ...(!campaignRules.requiresCampaign ? [{ value: "", label: t("noCampaignLabel", { defaultValue: "No campaign" }) }] : []),
          ...campaignOptions.map((campaign) => ({
          value: campaign.id,
          label: campaign.title,
          ...(onOpenCampaign
            ? {
                actionIcon: "eye",
                actionAccessibilityLabel: t("openCampaignPublic", { defaultValue: "View campaign" })
              }
            : {})
        }))]}
        selectedValues={[campaignId]}
        multiple={false}
        onDismiss={() => setShowCampaignDialog(false)}
        onChange={(values) => {
          const nextId = values[0] ?? "";
          if (!saving && campaignRules.canSwitch && (!campaignRules.requiresCampaign || nextId)) setCampaignId(nextId);
        }}
        {...(onOpenCampaign ? { onItemAction: (item: { value: string }) => onOpenCampaign(item.value) } : {})}
        testID="resource-campaign-dialog"
      />

      <Snackbar visible={snackbarMessage !== null} onDismiss={() => setSnackbarMessage(null)}>
        {snackbarMessage ?? ""}
      </Snackbar>
    </ScreenContainer>
  );
}

interface ToggleRowProps {
  label: string;
  value: boolean;
  onToggle: () => void;
}

function ToggleRow({ label, value, onToggle }: ToggleRowProps): React.JSX.Element {
  const color = value ? designTokens.colors.primary : "#000";

  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} onPress={onToggle}>
      <View style={styles.toggleRow}>
        <Icon source={value ? "checkbox-marked" : "checkbox-blank-outline"} size={24} color={color} />
        <Text style={[styles.toggleText, { color }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: designTokens.spacing.lg
  },
  scroll: {
    flex: 1
  },
  pageTitle: {
    fontFamily: appFontFamilies.title,
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  content: {
    gap: designTokens.spacing.sm,
    paddingBottom: designTokens.spacing.md
  },
  saveFooter: {
    paddingTop: designTokens.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#f1d6bf"
  },
  divider: {
    marginVertical: designTokens.spacing.xs
  },
  categoryHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  categoryTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: designTokens.spacing.xs
  },
  categorySubtitle: {
    opacity: 0.75
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: designTokens.spacing.xs,
    paddingVertical: 4
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: designTokens.spacing.xs,
    paddingVertical: 3
  },
  toggleText: {
    flexShrink: 1,
    fontFamily: appFontFamilies.general
  },
  validationZone: {
    gap: designTokens.spacing.xs
  },
  warningText: {
    color: designTokens.colors.primary,
    fontSize: 12,
    fontFamily: appFontFamilies.general
  }
});
