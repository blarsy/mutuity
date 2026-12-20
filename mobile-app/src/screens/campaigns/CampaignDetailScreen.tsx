import React, { useEffect, useMemo, useRef, useState } from "react";
import { logUserActionError } from "../../services/monitoring/logger";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { Chip, Icon, Snackbar, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";

import { InlineHtml } from "../../components/InlineHtml";
import {
  NavigationBackHeader,
  DateTimePickerField,
  FormFieldLabel,
  FormTextInput,
  ImagePickerField,
  PrimaryButton,
  ScreenContainer
} from "../../components/primitives";
import { CampaignModerationStatus } from "../../services/graphql/generated";
import { createCampaignForAccount, updateCampaignById, type CampaignItem } from "../../services/graphql/campaigns";
import { appFontFamilies } from "../../theme/fonts";
import { designTokens } from "../../theme/tokens";
import { RichTextField } from "../../components/RichTextField";

export interface CampaignDetailScreenProps {
  campaign: CampaignItem;
  creatorAccountId: string | null;
  isNew?: boolean;
  moderationMode?: boolean;
  moderationJournal?: React.ReactNode;
  moderationTriage?: React.ReactNode;
  onApprovePendingEntry?: (entryId: string) => Promise<void> | void;
  onRejectPendingEntry?: (entryId: string) => Promise<void> | void;
  onBack?: () => void;
  onSaved?: () => void;
}

const DEFAULT_REWARDS_MULTIPLIER = "5";
const DEFAULT_AIRDROP_AMOUNT = "3000";

function plainTextFromRichText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatDateTime(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function campaignStatusLabel(status: CampaignModerationStatus): { key: string; defaultValue: string } {
  if (status === CampaignModerationStatus.Approved) {
    return { key: "campaignStatusApproved", defaultValue: "Approved" };
  }
  if (status === CampaignModerationStatus.AwaitingAdaptation) {
    return { key: "campaignStatusAwaitingAdaptation", defaultValue: "Awaiting Adaptation" };
  }
  return { key: "campaignStatusPending", defaultValue: "Pending" };
}

export function CampaignDetailScreen({
  campaign,
  creatorAccountId,
  isNew = false,
  moderationMode = false,
  moderationJournal,
  moderationTriage,
  onApprovePendingEntry,
  onRejectPendingEntry,
  onBack,
  onSaved
}: CampaignDetailScreenProps): React.JSX.Element {
  const { t, i18n } = useTranslation(["common", "us3"]);
  const scrollViewRef = useRef<ScrollView>(null);
  const [title, setTitle] = useState(campaign.title);
  const [theme, setTheme] = useState(campaign.theme ?? "");
  const [description, setDescription] = useState(campaign.description);

  const defaultStartAt = useMemo(() => new Date(), []);
  const defaultAirdropAt = useMemo(() => new Date(Date.now() + 15 * 24 * 60 * 60 * 1000), []);
  const defaultEndAt = useMemo(() => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), []);

  const [startAt, setStartAt] = useState<Date>(
    campaign.startAt ? new Date(campaign.startAt) : defaultStartAt
  );
  const [airdropAt, setAirdropAt] = useState<Date>(
    campaign.airdropAt ? new Date(campaign.airdropAt) : defaultAirdropAt
  );
  const [endAt, setEndAt] = useState<Date>(
    campaign.endAt ? new Date(campaign.endAt) : defaultEndAt
  );
  const [rewardsMultiplier, setRewardsMultiplier] = useState(
    String(campaign.rewardsMultiplier ?? DEFAULT_REWARDS_MULTIPLIER)
  );
  const [airdropAmount, setAirdropAmount] = useState(
    String(campaign.airdropAmount ?? DEFAULT_AIRDROP_AMOUNT)
  );
  const [managerNoteFromCreator, setManagerNoteFromCreator] = useState(
    campaign.managerNoteFromCreator ?? ""
  );
  const [imageUri, setImageUri] = useState<string | null>(campaign.imageUrl ?? null);
  const [saving, setSaving] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [approvingEntries, setApprovingEntries] = useState<string[]>([]);
  const [rejectingEntries, setRejectingEntries] = useState<string[]>([]);

  useEffect(() => {
    setTitle(campaign.title);
    setTheme(campaign.theme ?? "");
    setDescription(campaign.description ?? "");
    setStartAt(campaign.startAt ? new Date(campaign.startAt) : defaultStartAt);
    setAirdropAt(campaign.airdropAt ? new Date(campaign.airdropAt) : defaultAirdropAt);
    setEndAt(campaign.endAt ? new Date(campaign.endAt) : defaultEndAt);
    setRewardsMultiplier(String(campaign.rewardsMultiplier ?? DEFAULT_REWARDS_MULTIPLIER));
    setAirdropAmount(String(campaign.airdropAmount ?? DEFAULT_AIRDROP_AMOUNT));
    setManagerNoteFromCreator(campaign.managerNoteFromCreator ?? "");
    setImageUri(campaign.imageUrl ?? null);
  }, [campaign, defaultAirdropAt, defaultEndAt, defaultStartAt]);

  const withRequiredMark = (label: string): string => `${label} *`;

  const isCreator = creatorAccountId === campaign.creatorAccountId;
  const isApproved = campaign.moderationStatus === CampaignModerationStatus.Approved;
  const isPending = campaign.moderationStatus === CampaignModerationStatus.Pending;
  const isAwaitingAdaptation = campaign.moderationStatus === CampaignModerationStatus.AwaitingAdaptation;
  const canEditCampaign = isCreator && (isPending || isAwaitingAdaptation);
  const formDisabled = moderationMode && !canEditCampaign;
  const pendingEntries = campaign.pendingEntries ?? [];

  const validationError = useMemo(() => {
    if (title.trim().length === 0) {
      return t("fieldRequired", { ns: "common", defaultValue: "This field is required." });
    }

    if (plainTextFromRichText(theme).length === 0) {
      return t("campaignThemeRequired", { ns: "us3", defaultValue: "Theme is required." });
    }

    if (description.trim().length === 0) {
      return t("fieldRequired", { ns: "common", defaultValue: "This field is required." });
    }

    if (description.trim().length > 500) {
      return t("campaignDescriptionMaxLength", {
        ns: "us3",
        defaultValue: "Description must be 500 characters or fewer."
      });
    }

    if (!startAt || !airdropAt || !endAt) {
      return t("campaignDatesRequired", { ns: "us3", defaultValue: "Start, airdrop and end dates are required." });
    }

    const start = startAt.getTime();
    const airdrop = airdropAt.getTime();
    const end = endAt.getTime();

    if (start >= end) {
      return t("campaignEndDateMustBeAfterStart", {
        ns: "us3",
        defaultValue: "End date must be after start date."
      });
    }

    if (airdrop < start || airdrop > end) {
      return t("campaignAirdropDateMustBeBetween", {
        ns: "us3",
        defaultValue: "Airdrop date must be between start and end."
      });
    }

    const multiplier = Number(rewardsMultiplier);
    if (!Number.isInteger(multiplier) || multiplier < 5 || multiplier > 10) {
      return t("campaignRewardsMultiplierRange", {
        ns: "us3",
        defaultValue: "Rewards multiplier must be between 5 and 10."
      });
    }

    const amount = Number(airdropAmount);
    if (!Number.isInteger(amount) || amount < 3000 || amount > 8000) {
      return t("campaignAirdropAmountRange", {
        ns: "us3",
        defaultValue: "Airdrop amount must be between 3000 and 8000."
      });
    }

    return null;
  }, [airdropAmount, airdropAt, description, endAt, rewardsMultiplier, startAt, t, theme, title]);

  const saveCampaign = async (): Promise<void> => {
    setHasAttemptedSubmit(true);

    if (validationError) {
      setSnackbarMessage(validationError);
      return;
    }

    if (!canEditCampaign && !isNew) {
      setSnackbarMessage(
        t("campaignCannotEditOthers", { ns: "us3", defaultValue: "You can only edit your own campaigns." })
      );
      return;
    }

    setSaving(true);

    try {
      const input = {
        title,
        theme,
        description,
        startAt: startAt?.toISOString() ?? "",
        airdropAt: airdropAt?.toISOString() ?? "",
        endAt: endAt?.toISOString() ?? "",
        rewardsMultiplier: Number(rewardsMultiplier),
        airdropAmount: Number(airdropAmount),
        imageUrl: imageUri,
        managerNoteFromCreator: managerNoteFromCreator.trim()
      };

      if (isNew) {
        if (!creatorAccountId) {
          throw new Error("Cannot create campaign: missing account");
        }

        await createCampaignForAccount(creatorAccountId, input);
      } else {
        await updateCampaignById(campaign.id, input);
      }

      setSnackbarMessage(t("campaignSavedSuccess", { ns: "us3", defaultValue: "Campaign saved." }));
      onSaved?.();
    } catch (error) {
      logUserActionError(isNew ? "campaign-create-failed" : "campaign-update-failed", error);
      setSnackbarMessage(
        t("campaignSaveError", { ns: "us3", defaultValue: "We could not save this campaign." })
      );
    } finally {
      setSaving(false);
    }
  };

  const handleApproveEntry = async (entryId: string): Promise<void> => {
    if (!onApprovePendingEntry) {
      return;
    }

    setApprovingEntries((prev) => [...prev, entryId]);

    try {
      await onApprovePendingEntry(entryId);
    } catch (error) {
      logUserActionError("campaign-entry-approve-failed", error);
      setSnackbarMessage(
        t("campaignEntryApproveError", { ns: "us3", defaultValue: "Could not approve entry." })
      );
    } finally {
      setApprovingEntries((prev) => prev.filter((id) => id !== entryId));
    }
  };

  const handleRejectEntry = async (entryId: string): Promise<void> => {
    if (!onRejectPendingEntry) {
      return;
    }

    setRejectingEntries((prev) => [...prev, entryId]);

    try {
      await onRejectPendingEntry(entryId);
    } catch (error) {
      logUserActionError("campaign-entry-reject-failed", error);
      setSnackbarMessage(
        t("campaignEntryRejectError", { ns: "us3", defaultValue: "Could not reject entry." })
      );
    } finally {
      setRejectingEntries((prev) => prev.filter((id) => id !== entryId));
    }
  };

  return (
    <ScreenContainer testID={moderationMode ? "campaign-moderation-screen" : "campaign-detail-screen"} style={styles.root}>
      <NavigationBackHeader
        onBack={onBack}
        accessibilityLabel={t("backToMyHubLabel", { ns: "common", defaultValue: "Back" })}
      />

      <View style={styles.headerTitleRow}>
        <Text accessibilityRole="header" variant="headlineSmall" style={styles.pageTitle}>
          {isNew ? t("newCampaignTitle", { ns: "us3", defaultValue: "New Campaign" }) : campaign.title}
        </Text>
        {moderationMode ? (
          <View style={styles.moderationStatusRow}>
            <Text variant="labelSmall">{t("campaignModerationStatus", { ns: "us3", defaultValue: "Campaign status" })}</Text>
            <Chip compact>{t(campaignStatusLabel(campaign.moderationStatus).key, { ns: "us3", defaultValue: campaignStatusLabel(campaign.moderationStatus).defaultValue })}</Chip>
          </View>
        ) : null}
      </View>

      {moderationMode ? moderationJournal : null}

      <ScrollView ref={scrollViewRef} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {moderationMode && isApproved ? (
          <View accessibilityRole="alert" style={styles.approvedAlert}>
            <Icon source="information-outline" size={22} color={designTokens.colors.primary} />
            <Text variant="bodySmall" style={styles.approvedAlertText}>
              {t("campaignCanNoMoreBeModified", { ns: "us3", defaultValue: "This campaign has been approved and can no longer be modified." })}
            </Text>
          </View>
        ) : null}
        {!isNew && (!moderationMode || !isApproved) && (
          <Text variant="bodySmall" testID="campaign-created-at">
            {t("labels.created", { ns: "us3", defaultValue: "Created" })}: {formatDateTime(campaign.createdAt, i18n.language)}
          </Text>
        )}

        {(moderationMode && !isApproved) || canEditCampaign || isNew ? (
          <>
            <FormTextInput
              label={withRequiredMark(t("campaignTitleLabel", { ns: "us3", defaultValue: "Title" }))}
              accessibilityLabel={t("campaignTitleLabel", { ns: "us3", defaultValue: "Title" })}
              value={title}
              onChangeText={setTitle}
              disabled={formDisabled}
            />

            <RichTextField
              label={withRequiredMark(t("campaignThemeLabel", { ns: "us3", defaultValue: "Theme" }))}
              accessibilityLabel={t("campaignThemeLabel", { ns: "us3", defaultValue: "Theme" })}
              value={theme}
              onChange={setTheme}
              scrollViewRef={scrollViewRef}
              editable={!formDisabled}
            />

            <FormTextInput
              label={withRequiredMark(t("campaignDescriptionLabel", { ns: "us3", defaultValue: "Description" }))}
              accessibilityLabel={t("campaignDescriptionLabel", { ns: "us3", defaultValue: "Description" })}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={4}
              disabled={formDisabled}
            />

            <ImagePickerField
              label={t("campaignImageLabel", { ns: "us3", defaultValue: "Campaign image" })}
              accessibilityLabel={t("campaignImageLabel", { ns: "us3", defaultValue: "Campaign image" })}
              imageUri={imageUri}
              onChange={setImageUri}
              addFromCameraLabel={t("addFromCameraLabel", { ns: "common", defaultValue: "Take photo" })}
              addFromLibraryLabel={t("addFromLibraryLabel", { ns: "common", defaultValue: "Pick from library" })}
              disabled={formDisabled}
            />

            <DateTimePickerField
              label={withRequiredMark(t("campaignStartDateLabel", { ns: "us3", defaultValue: "Start date" }))}
              value={startAt}
              onChange={(nextValue: Date | undefined) => {
                if (nextValue) setStartAt(nextValue);
              }}
              testID="campaign-start-date"
              allowClear={false}
              disabled={formDisabled}
            />

            <DateTimePickerField
              label={withRequiredMark(t("campaignAirdropDateLabel", { ns: "us3", defaultValue: "Airdrop date" }))}
              value={airdropAt}
              onChange={(nextValue: Date | undefined) => {
                if (nextValue) setAirdropAt(nextValue);
              }}
              testID="campaign-airdrop-date"
              allowClear={false}
              disabled={formDisabled}
            />

            <DateTimePickerField
              label={withRequiredMark(t("campaignEndDateLabel", { ns: "us3", defaultValue: "End date" }))}
              value={endAt}
              onChange={(nextValue: Date | undefined) => {
                if (nextValue) setEndAt(nextValue);
              }}
              testID="campaign-end-date"
              allowClear={false}
              disabled={formDisabled}
            />

            <FormTextInput
              label={withRequiredMark(t("campaignRewardsMultiplierLabel", { ns: "us3", defaultValue: "Rewards multiplier" }))}
              accessibilityLabel={t("campaignRewardsMultiplierLabel", { ns: "us3", defaultValue: "Rewards multiplier" })}
              value={rewardsMultiplier}
              onChangeText={setRewardsMultiplier}
              keyboardType="numeric"
              disabled={formDisabled}
            />

            <FormTextInput
              label={withRequiredMark(t("campaignAirdropAmountLabel", { ns: "us3", defaultValue: "Airdrop amount" }))}
              accessibilityLabel={t("campaignAirdropAmountLabel", { ns: "us3", defaultValue: "Airdrop amount" })}
              value={airdropAmount}
              onChangeText={setAirdropAmount}
              keyboardType="numeric"
              disabled={formDisabled}
            />

            <FormTextInput
              label={t("campaignNoteForManagerLabel", { ns: "us3", defaultValue: "Note for manager" })}
              accessibilityLabel={t("campaignNoteForManagerLabel", { ns: "us3", defaultValue: "Note for manager" })}
              value={managerNoteFromCreator}
              onChangeText={setManagerNoteFromCreator}
              multiline
              numberOfLines={3}
              disabled={formDisabled}
            />

            {hasAttemptedSubmit && validationError ? <Text style={styles.warningText}>{validationError}</Text> : null}

            {!formDisabled ? (
              <PrimaryButton
                label={isNew ? t("createCampaignLabel", { ns: "us3", defaultValue: "Create campaign" }) : t("saveCampaignLabel", { ns: "us3", defaultValue: "Save campaign" })}
                onPress={() => void saveCampaign()}
                loading={saving}
                disabled={saving}
              />
            ) : null}
          </>
        ) : !moderationMode ? (
          <View style={styles.detailsBlock} testID="campaign-details">
            {campaign.imageUrl ? (
              <Image
                source={{ uri: campaign.imageUrl }}
                accessibilityLabel={campaign.title}
                style={styles.campaignImage}
                resizeMode="cover"
              />
            ) : null}
            <FormFieldLabel>
              {t("campaignDescriptionLabel", { ns: "us3", defaultValue: "Description" })}
            </FormFieldLabel>
            <InlineHtml
              html={campaign.description}
              emptyFallback={t("campaignDescriptionEmpty", { ns: "us3", defaultValue: "No description." })}
            />
            {[
              [t("campaignStartDateLabel", { ns: "us3", defaultValue: "Start date" }), formatDateTime(campaign.startAt, i18n.language)],
              [t("campaignEndDateLabel", { ns: "us3", defaultValue: "End date" }), formatDateTime(campaign.endAt, i18n.language)],
              [t("campaignAirdropDateLabel", { ns: "us3", defaultValue: "Airdrop date" }), formatDateTime(campaign.airdropAt, i18n.language)],
              [t("campaignAirdropAmountLabel", { ns: "us3", defaultValue: "Airdrop amount" }), campaign.airdropAmount ?? "—"],
              [t("campaignRewardsMultiplierLabel", { ns: "us3", defaultValue: "Rewards multiplier" }), campaign.rewardsMultiplier ?? "—"]
            ].map(([label, value]) => (
              <Text key={label} variant="bodySmall">{label}: {value}</Text>
            ))}
          </View>
        ) : null}

        {moderationMode ? moderationTriage : null}

        {isApproved && pendingEntries.length > 0 && (
          <View style={styles.moderationBlock}>
            <FormFieldLabel style={styles.sectionTitle}>
              {t("campaignPendingEntriesLabel", { ns: "us3", defaultValue: "Pending entries" })}
            </FormFieldLabel>

            {pendingEntries.map((entry) => {
              const isApproving = approvingEntries.includes(entry.id);
              const isRejecting = rejectingEntries.includes(entry.id);
              const isBusy = isApproving || isRejecting;

              return (
                <View key={entry.id} style={styles.entryCard}>
                  <View style={styles.entryInfo}>
                    <Text variant="labelSmall" style={styles.entryType}>
                      {entry.type.toUpperCase()}
                    </Text>
                    <Text variant="bodySmall">{entry.title}</Text>
                    <Text variant="labelSmall" style={styles.entryCreator}>
                      {t("campaignEntryCreatedBy", {
                        ns: "us3",
                        defaultValue: "by {{creator}}",
                        creator: entry.creatorDisplayName ?? t("unknown", { defaultValue: "Unknown" })
                      })}
                    </Text>
                  </View>

                  <View style={styles.entryActions}>
                    <PrimaryButton
                      label={t("approveLabel", { ns: "common", defaultValue: "Approve" })}
                      onPress={() => void handleApproveEntry(entry.id)}
                      loading={isApproving}
                      disabled={isBusy}
                    />
                    <PrimaryButton
                      label={t("rejectLabel", { ns: "common", defaultValue: "Reject" })}
                      onPress={() => void handleRejectEntry(entry.id)}
                      loading={isRejecting}
                      disabled={isBusy}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {!isNew && (isApproved || isPending) && (
          <View style={styles.statsBlock}>
            <FormFieldLabel style={styles.sectionTitle}>
              {t("campaignStatsLabel", { ns: "us3", defaultValue: "Campaign stats" })}
            </FormFieldLabel>
            <Text variant="bodySmall">
              {t("campaignResourcesCount", {
                ns: "us3",
                defaultValue_one: "{{count}} resource",
                defaultValue_other: "{{count}} resources",
                count: campaign.resourceCount
              })}
              {(campaign.pendingResourceCount ?? 0) > 0 ? ` ${t("campaignStatsPendingCount", {
                ns: "us3",
                defaultValue: "({{count}} pending)",
                count: campaign.pendingResourceCount ?? 0
              })}` : null}
            </Text>
            <Text variant="bodySmall">
              {t("campaignNeedsCount", {
                ns: "us3",
                defaultValue_one: "{{count}} need",
                defaultValue_other: "{{count}} needs",
                count: campaign.needCount
              })}
              {(campaign.pendingNeedCount ?? 0) > 0 ? ` ${t("campaignStatsPendingCount", {
                ns: "us3",
                defaultValue: "({{count}} pending)",
                count: campaign.pendingNeedCount ?? 0
              })}` : null}
            </Text>
          </View>
        )}
      </ScrollView>

      <Snackbar visible={snackbarMessage !== null} onDismiss={() => setSnackbarMessage(null)}>
        {snackbarMessage ?? ""}
      </Snackbar>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: designTokens.spacing.lg,
    position: "relative"
  },
  headerTitleRow: {
    marginTop: 4,
    marginBottom: designTokens.spacing.md
  },
  moderationStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: designTokens.spacing.xs
  },
  approvedAlert: {
    alignItems: "center",
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: designTokens.radius.md,
    flexDirection: "row",
    gap: designTokens.spacing.xs,
    padding: designTokens.spacing.sm
  },
  approvedAlertText: {
    color: designTokens.colors.primary,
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
  moderationBlock: {
    gap: designTokens.spacing.sm,
    marginTop: designTokens.spacing.md
  },
  sectionTitle: {
    fontFamily: appFontFamilies.altGeneral,
    textTransform: "uppercase",
    letterSpacing: 0.4
  },
  entryCard: {
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.sm,
    gap: designTokens.spacing.xs
  },
  entryInfo: {
    gap: designTokens.spacing.xs
  },
  entryType: {
    color: designTokens.colors.primary,
    fontFamily: appFontFamilies.general,
    textTransform: "uppercase"
  },
  entryCreator: {
    color: designTokens.colors.secondary,
    fontFamily: appFontFamilies.general,
    fontSize: 11
  },
  entryActions: {
    flexDirection: "row",
    gap: designTokens.spacing.xs,
    marginTop: designTokens.spacing.xs
  },
  statsBlock: {
    backgroundColor: designTokens.colors.primaryContainer,
    borderRadius: designTokens.radius.md,
    padding: designTokens.spacing.sm,
    gap: designTokens.spacing.xs,
    marginTop: designTokens.spacing.md
  },
  warningText: {
    color: designTokens.colors.primary,
    fontFamily: appFontFamilies.general,
    fontSize: 12
  },
  detailsBlock: {
    gap: designTokens.spacing.sm
  },
  campaignImage: {
    width: "100%",
    maxWidth: 320,
    aspectRatio: 1,
    borderRadius: designTokens.radius.md
  }
});
