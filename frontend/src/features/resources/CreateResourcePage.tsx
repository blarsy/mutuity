import { useRouter } from "next/router";
import { useMutation, useQuery } from "@apollo/client/react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  FormGroup,
  Stack,
  TextField,
  Typography
} from "@mui/material";
import { Form, Formik } from "formik";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthProvider";
import { useRequireAuth } from "../auth/requireAuth";
import { RichTextEditor } from "../../components/richText/RichTextEditor";
import { ImageUploadField } from "../../components/ImageUploadField";
import { getAmountForIntensityPosition, getIntensityPositionForAmount, getIntensityRangeLabel, getIntensityZoneForAmount, VerticalIntensityPicker } from "../../components/VerticalIntensityPicker";
import { TokenAmount } from "../../components/TokenAmount";
import { LocationPicker } from "../../components/LocationPicker";
import { CategoriesPicker } from "../../components/CategoriesPicker";
import { getUserFacingGraphQLErrorMessage } from "../../services/graphql/errorMessages";
import {
  CREATE_CAMPAIGN_RESOURCE_MUTATION,
  LINKABLE_RESOURCE_CAMPAIGN_OPTIONS_QUERY,
  PUBLISH_RESOURCE_MUTATION,
  RESOURCE_CATEGORY_OPTIONS_QUERY,
  RESOURCE_EDIT_DETAIL_QUERY
} from "./resources.queries";
import {
  createResourceInitialValues,
  createResourceValidationSchema,
  normalizeOptionalResourceCoordinate,
  toGraphQLResourceIntensity,
  type CreateResourceValues
} from "./createResource.validation";
import type { AccountProfileQuery, LinkableResourceCampaignOptionsQuery, PublishResourceMutation, PublishResourceMutationVariables, ResourceCategoryOptionsQuery, ResourceEditDetailQuery } from "../../graphql/generated";
import { NeedIntensity } from "../../graphql/generated";
import { PageContainer } from "../../components/PageContainer";
import { DateTimePickerField } from "../../components/DateTimePickerField";
import { toDateTimeLocalValue } from "../../components/dateTime";
import { ACCOUNT_PROFILE_QUERY } from "../profile/profile.queries";
import { CampaignListingFeedback } from "../campaigns/CampaignListingFeedback";
import { CampaignPicker } from "../campaigns/CampaignPicker";
import { campaignSelectionLocked, effectiveCampaignRelation, isCurrentCampaignRelation, isOngoingCampaignRelation, shouldSubmitCampaignLink, useCampaignLifecycleNow, type CampaignListingRelation } from "../campaigns/campaignListingLifecycle";

type ResourceEditorData = Omit<ResourceEditDetailQuery, "resourceById"> & {
  resourceById: (Omit<NonNullable<ResourceEditDetailQuery["resourceById"]>, "campaignResourcesByResourceId"> & {
    campaignResourcesByResourceId: { nodes: CampaignListingRelation[] };
  }) | null;
};

function normalizeOptionalInteger(value: number | "") {
  if (value === "") {
    return undefined;
  }

  return Number.isFinite(Number(value)) ? Number(value) : undefined;
}

function fromGraphQLResourceIntensity(value: "LEG_UP" | "SHARING" | "COMMITMENT" | "RARE_CONTRIBUTION") {
  switch (value) {
    case "LEG_UP":
      return "leg_up" as const;
    case "SHARING":
      return "sharing" as const;
    case "COMMITMENT":
      return "commitment" as const;
    case "RARE_CONTRIBUTION":
      return "rare_contribution" as const;
    default:
      return "sharing" as const;
  }
}

function isCampaignActive(now: Date, startAtIso: string, endAtIso: string) {
  return now >= new Date(startAtIso) && now < new Date(endAtIso);
}

export default function CreateResourcePage() {
  const router = useRouter();
  const { t, i18n } = useTranslation("resources");
  const { session } = useAuth();
  const accountId = session.account?.id ?? null;
  const resourceId = typeof router.query.resourceId === "string" ? router.query.resourceId : null;
  const isEditMode = Boolean(resourceId);
  const now = useCampaignLifecycleNow();
  const resubmitRequested = useRef(false);
  const [publishResource, { loading, error }] = useMutation<
    PublishResourceMutation,
    PublishResourceMutationVariables
  >(PUBLISH_RESOURCE_MUTATION);
  const [createCampaignResource, { error: createCampaignResourceError }] = useMutation(
    CREATE_CAMPAIGN_RESOURCE_MUTATION
  );
  const { data: categoryData, loading: loadingCategories, error: categoryError } =
    useQuery<ResourceCategoryOptionsQuery>(RESOURCE_CATEGORY_OPTIONS_QUERY);
  const {
    data: campaignData,
    loading: loadingCampaigns,
    error: campaignError
  } = useQuery<LinkableResourceCampaignOptionsQuery>(LINKABLE_RESOURCE_CAMPAIGN_OPTIONS_QUERY);
  const {
    data: editData,
    loading: loadingEditResource,
    error: editResourceError
  } = useQuery<ResourceEditorData>(RESOURCE_EDIT_DETAIL_QUERY, {
    fetchPolicy: "network-only",
    skip: !resourceId,
    variables: {
      resourceId: resourceId ?? ""
    }
  });
  const { isAuthenticated, isChecking, isRedirecting } = useRequireAuth();
  const {
    data: accountProfileData,
    loading: loadingAccountProfile
  } = useQuery<AccountProfileQuery>(ACCOUNT_PROFILE_QUERY, {
    skip: !router.isReady || isEditMode || !accountId,
    variables: { accountId: accountId ?? "" }
  });
  const errorMessage = getUserFacingGraphQLErrorMessage(error)
    ?? getUserFacingGraphQLErrorMessage(createCampaignResourceError);
  const categoryErrorMessage = getUserFacingGraphQLErrorMessage(categoryError);
  const editResourceErrorMessage = getUserFacingGraphQLErrorMessage(editResourceError);

  const categoryOptions = categoryData?.allResourceCategories?.nodes ?? [];
  const editResource = editData?.resourceById ?? null;
  const relation = effectiveCampaignRelation(editResource?.campaignResourcesByResourceId.nodes ?? [], now);
  const currentCampaignId = relation && isOngoingCampaignRelation(relation, now) ? relation.campaignId : "";
  const campaignLocked = campaignSelectionLocked(relation, now);
  const hasCurrentCampaign = Boolean(relation && isCurrentCampaignRelation(relation, now));
  const campaignOptions = useMemo(() => {
    const options = (campaignData?.allCampaigns?.nodes ?? []).filter(
      campaign => campaign.id === currentCampaignId || isCampaignActive(new Date(now), campaign.startAt, campaign.endAt)
    );
    if (currentCampaignId && relation?.campaignByCampaignId && !options.some(node => node.id === currentCampaignId)) {
      options.push({ __typename: "Campaign", id: currentCampaignId, ...relation.campaignByCampaignId });
    }
    return options;
  }, [campaignData?.allCampaigns?.nodes, currentCampaignId, relation, now]);

  const initialValues = useMemo<CreateResourceValues>(() => {
    if (!editResource) {
      const profile = accountProfileData?.accountById;
      const hasProfileLocation = Boolean(profile?.location?.trim());
      return {
        ...createResourceInitialValues,
        location: hasProfileLocation ? profile?.location ?? "" : "",
        latitude: hasProfileLocation ? normalizeOptionalResourceCoordinate(profile?.latitude) ?? "" : "",
        longitude: hasProfileLocation ? normalizeOptionalResourceCoordinate(profile?.longitude) ?? "" : ""
      };
    }

    return {
      title: editResource.title,
      description: editResource.description ?? "",
      imageUrls: editResource.imageUrls.filter((u): u is string => u != null),
      location: editResource.location ?? "",
      latitude: normalizeOptionalResourceCoordinate(editResource.latitude) ?? "",
      longitude: normalizeOptionalResourceCoordinate(editResource.longitude) ?? "",
      intensity: fromGraphQLResourceIntensity(editResource.intensity),
      defaultTokenAmount: editResource.defaultTokenAmount ?? "",
      categoryCodes: (editResource.resourceCategoryAssignmentsByResourceId?.nodes ?? []).map(node => node.categoryCode),
      campaignId: currentCampaignId,
      isProduct: editResource.isProduct,
      isService: editResource.isService,
      canBeGiven: editResource.canBeGiven,
      canBeExchanged: editResource.canBeExchanged,
      canBeTakenAway: editResource.canBeTakenAway,
      canBeDelivered: editResource.canBeDelivered,
      expiresAt: toDateTimeLocalValue(editResource.expiresAt)
    };
  }, [accountProfileData?.accountById, currentCampaignId, editResource]);

  const submit = async (values: CreateResourceValues, resubmit = false) => {
    const result = await publishResource({
      variables: {
        resourceId: resourceId ?? undefined,
        title: values.title.trim(),
        description: values.description.trim() || undefined,
        location: values.location.trim() || (isEditMode ? null : undefined),
        latitude: normalizeOptionalResourceCoordinate(values.latitude) ?? (isEditMode ? null : undefined),
        longitude: normalizeOptionalResourceCoordinate(values.longitude) ?? (isEditMode ? null : undefined),
        intensity: toGraphQLResourceIntensity(values.intensity) as unknown as NeedIntensity,
        defaultTokenAmount: normalizeOptionalInteger(values.defaultTokenAmount),
        categoryCodes: values.categoryCodes.length > 0 ? values.categoryCodes : undefined,
        imageUrls: values.imageUrls.length > 0 ? values.imageUrls : undefined,
        isProduct: values.isProduct,
        isService: values.isService,
        canBeGiven: values.canBeGiven,
        canBeExchanged: values.canBeExchanged,
        canBeTakenAway: values.canBeTakenAway,
        canBeDelivered: values.canBeDelivered,
        expiresAt: values.expiresAt ? new Date(values.expiresAt).toISOString() : undefined
      }
    });

    const savedResourceId = result.data?.publishResource?.resource?.id;
    if (!savedResourceId) {
      throw new Error("Resource save did not return an ID");
    }

    if (shouldSubmitCampaignLink(currentCampaignId, values.campaignId, resubmit)) {
      await createCampaignResource({
        variables: { campaignId: values.campaignId, resourceId: savedResourceId }
      });
    }

    await router.push("/resources/manage");
  };

  if (!isAuthenticated) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Typography component="h1" gutterBottom variant="h4">
            {t("form.title")}
          </Typography>
          <Alert severity="info">
            {isChecking ? t("authGuard.checking", { ns: "common" }) : isRedirecting ? t("authGuard.redirecting", { ns: "common" }) : t("authGuard.signInRequired", { ns: "common" })}
          </Alert>
        </Box>
      </PageContainer>
    );
  }

  if (isEditMode && loadingEditResource) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Typography component="h1" gutterBottom variant="h4">
            {t("form.title")}
          </Typography>
          <Alert severity="info">{t("form.loading")}</Alert>
        </Box>
      </PageContainer>
    );
  }

  if (isEditMode && !editResource && !loadingEditResource) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Typography component="h1" gutterBottom variant="h4">
            {t("form.title")}
          </Typography>
          <Alert severity="warning">{t("form.notFound")}</Alert>
        </Box>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Box sx={{ py: 6 }}>
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2} sx={{ mb: 3 }}>
          <Box>
            <Typography component="h1" gutterBottom variant="h4">
              {t("form.title")}
            </Typography>
            <Typography color="text.secondary">
              {t("form.subtitle")}
            </Typography>
          </Box>
        </Stack>

        {categoryErrorMessage ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {categoryErrorMessage}
          </Alert>
        ) : null}

        {getUserFacingGraphQLErrorMessage(campaignError) ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {getUserFacingGraphQLErrorMessage(campaignError)}
          </Alert>
        ) : null}

        {editResourceErrorMessage ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {editResourceErrorMessage}
          </Alert>
        ) : null}

        {!router.isReady || (!isEditMode && accountId && loadingAccountProfile) ? (
          <Alert severity="info">{t("form.loading")}</Alert>
        ) : <Formik
          enableReinitialize
          initialValues={initialValues}
          validationSchema={createResourceValidationSchema}
          onSubmit={async (values, helpers) => {
            helpers.setStatus(undefined);
            try {
              await submit(values, resubmitRequested.current);
            } catch (error) {
              helpers.setStatus(getUserFacingGraphQLErrorMessage(error as Parameters<typeof getUserFacingGraphQLErrorMessage>[0])
                ?? t("errors.genericRetry", { ns: "common" }));
            } finally {
              resubmitRequested.current = false;
              helpers.setSubmitting(false);
            }
          }}
        >
          {({ values, errors, touched, handleBlur, handleChange, isSubmitting, setFieldTouched, setFieldValue, setValues, submitForm, status }) => (
            <Form>
              <Stack spacing={2} gap={2}>
                {status ? <Alert severity="error">{status}</Alert> : null}
                <TextField
                  name="title"
                  label={t("form.titleLabel")}
                  value={values.title}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={Boolean(touched.title && errors.title)}
                  helperText={touched.title ? errors.title : ""}
                  required
                />
                <Stack direction={{ xs: "column", sm: "row" }} gap={2}>
                  <Stack direction="column" gap={2} style={{ flexBasis: "50%" }}>
                    <VerticalIntensityPicker
                      value={values.intensity}
                      position={typeof values.defaultTokenAmount === "number"
                        ? getIntensityPositionForAmount(values.intensity, values.defaultTokenAmount)
                        : null}
                      onChange={(zone, position) => {
                        void setFieldValue("intensity", zone);
                        void setFieldValue("defaultTokenAmount", getAmountForIntensityPosition(zone, position));
                      }}
                    />
                    <TextField
                      size="small"
                      type="number"
                      label={t("form.defaultTokenLabel")}
                      value={values.defaultTokenAmount}
                      onChange={event => {
                        const raw = event.target.value;
                        const amount = raw === "" ? "" : Number(raw);
                        void setFieldValue("defaultTokenAmount", amount);
                        if (typeof amount === "number" && amount > 0) {
                          void setFieldValue("intensity", getIntensityZoneForAmount(amount));
                        }
                      }}
                      onBlur={() => {
                        void setFieldTouched("intensity", true, true);
                        void setFieldTouched("defaultTokenAmount", true, true);
                      }}
                      inputProps={{ min: 1, step: 1 }}
                      error={Boolean(
                        (touched.intensity && errors.intensity) ||
                        (touched.defaultTokenAmount && errors.defaultTokenAmount)
                      )}
                      helperText={
                        (touched.intensity && errors.intensity)
                          ? String(errors.intensity)
                          : (touched.defaultTokenAmount && errors.defaultTokenAmount)
                          ? String(errors.defaultTokenAmount)
                          : `${t("intensity.rangeHint")}: ${getIntensityRangeLabel(values.intensity)}`
                      }
                    />
                    {typeof values.defaultTokenAmount === "number" && Number.isFinite(values.defaultTokenAmount) ? (
                      <TokenAmount sx={{ alignSelf: "center" }} amount={values.defaultTokenAmount} size={28} />
                    ) : null}

                    <Box>
                      <Typography gutterBottom variant="subtitle1">
                        {t("form.categoriesTitle")}
                      </Typography>
                      <Typography color="text.secondary" sx={{ mb: 1 }} variant="body2">
                        {t("form.categoriesHelper")}
                      </Typography>
                      {loadingCategories ? (
                        <Alert severity="info">{t("form.loadingCategories")}</Alert>
                      ) : (
                        <CategoriesPicker
                          options={categoryOptions}
                          selected={values.categoryCodes}
                          localizedLabel={(opt) => i18n.language === "fr" ? opt.labelFr : opt.label}
                          onChange={(codes) => {
                            void setFieldValue("categoryCodes", codes);
                          }}
                        />
                      )}
                    </Box>

                    {campaignLocked ? <Typography gutterBottom variant="subtitle1">
                      {t("form.campaignLabel")}
                    </Typography> : null}
                    <CampaignListingFeedback relation={relation} locked={campaignLocked} />
                    {relation?.status === "REJECTED" && values.campaignId === currentCampaignId && currentCampaignId
                        && Date.parse(relation.campaignByCampaignId?.startAt ?? "") <= now ? (
                        <Button type="button" variant="outlined" sx={{ alignSelf: "flex-start" }} disabled={isSubmitting || loading}
                          onClick={async () => {
                            resubmitRequested.current = true;
                            try { await submitForm(); } finally { resubmitRequested.current = false; }
                          }}>
                          {t("listingLifecycle.resubmit", { ns: "campaigns" })}
                        </Button>
                      ) : null}
                    {!campaignLocked ?  
                      <CampaignPicker
                        name="campaignId"
                        compact
                        label={t("form.campaignLabel", { defaultValue: "Campaign (optional)" })}
                        options={campaignOptions}
                        selected={values.campaignId ? [values.campaignId] : []}
                        onChange={ids => { void setFieldValue("campaignId", ids[0] ?? ""); }}
                        allowEmpty={!hasCurrentCampaign}
                        disabled={loadingCampaigns || campaignLocked || isSubmitting}
                        helperText={loadingCampaigns
                          ? t("form.loadingCampaigns", { defaultValue: "Loading campaigns..." })
                          : t("form.campaignHelper", { defaultValue: "Optionally join this resource to one campaign." })}
                      />: null}

                    <DateTimePickerField
                      name="expiresAt"
                      label={t("form.expiresAtLabel")}
                      value={values.expiresAt}
                      onChange={value => { void setFieldValue("expiresAt", value); }}
                      onBlur={handleBlur}
                      error={Boolean(touched.expiresAt && errors.expiresAt)}
                      helperText={
                        touched.expiresAt && errors.expiresAt
                          ? errors.expiresAt
                          : t("form.expiresAtHelper")
                      }
                      InputLabelProps={{ shrink: true }}
                    />
                  </Stack>
                  
                  <LocationPicker
                    style={{ flexBasis: "50%" }}
                    value={{
                      address: values.location,
                      latitude: values.latitude,
                      longitude: values.longitude
                    }}
                    onChange={(loc) => {
                      void setFieldValue("location", loc.address);
                      void setFieldValue("latitude", loc.latitude);
                      void setFieldValue("longitude", loc.longitude);
                    }}
                    onClear={() => {
                      void setValues(current => ({ ...current, location: "", latitude: "", longitude: "" }));
                    }}
                    onBlur={() => {
                      void setFieldTouched("location", true, true);
                      void setFieldTouched("latitude", true, true);
                      void setFieldTouched("longitude", true, true);
                    }}
                    addressLabel={t("form.locationLabel")}
                    addressError={Boolean(touched.location && errors.location)}
                    addressHelperText={
                      touched.location && errors.location
                        ? errors.location
                        : undefined
                    }
                    coordinatesError={Boolean(
                      (touched.latitude && errors.latitude) ||
                      (touched.longitude && errors.longitude)
                    )}
                    coordinatesHelperText={
                      (touched.latitude && errors.latitude)
                        ? errors.latitude
                        : (touched.longitude && errors.longitude)
                        ? errors.longitude
                        : undefined
                    }
                  />
                </Stack>

                <RichTextEditor
                  error={Boolean(touched.description && errors.description)}
                  helperText={touched.description ? errors.description : t("form.descriptionHelper")}
                  label={t("form.descriptionLabel")}
                  minHeight={220}
                  onBlur={() => {
                    void setFieldTouched("description", true, true);
                  }}
                  onChange={nextValue => {
                    void setFieldValue("description", nextValue, true);
                  }}
                  placeholder={t("form.descriptionLabel")}
                  value={values.description}
                />

                <ImageUploadField
                  imageUrls={values.imageUrls}
                  onImageAdded={(url) => {
                    void setFieldValue("imageUrls", [...values.imageUrls, url]);
                  }}
                  onImageRemoved={(index) => {
                    void setFieldValue(
                      "imageUrls",
                      values.imageUrls.filter((_, i) => i !== index),
                    );
                  }}
                />

                <Box>
                  <Typography gutterBottom variant="subtitle1">
                    {t("form.resourceTypeTitle")}
                  </Typography>
                  <FormGroup row>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={values.isProduct}
                          onChange={(_, checked) => {
                            void setFieldValue("isProduct", checked);
                          }}
                        />
                      }
                      label={t("form.isProduct")}
                    />
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={values.isService}
                          onChange={(_, checked) => {
                            void setFieldValue("isService", checked);
                          }}
                        />
                      }
                      label={t("form.isService")}
                    />
                  </FormGroup>
                  {errors.isService ? (
                    <Typography color="error" variant="caption">
                      {errors.isService}
                    </Typography>
                  ) : null}
                </Box>

                <Box>
                  <Typography gutterBottom variant="subtitle1">
                    {t("form.modalityFlagsTitle")}
                  </Typography>
                  <FormGroup row>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={values.canBeGiven}
                          onChange={(_, checked) => {
                            void setFieldValue("canBeGiven", checked);
                          }}
                        />
                      }
                      label={t("form.canBeGiven")}
                    />
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={values.canBeExchanged}
                          onChange={(_, checked) => {
                            void setFieldValue("canBeExchanged", checked);
                          }}
                        />
                      }
                      label={t("form.canBeExchanged")}
                    />
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={values.canBeTakenAway}
                          onChange={(_, checked) => {
                            void setFieldValue("canBeTakenAway", checked);
                          }}
                        />
                      }
                      label={t("form.canBeTakenAway")}
                    />
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={values.canBeDelivered}
                          onChange={(_, checked) => {
                            void setFieldValue("canBeDelivered", checked);
                          }}
                        />
                      }
                      label={t("form.canBeDelivered")}
                    />
                  </FormGroup>
                </Box>

                <Button disabled={isSubmitting || loading || loadingCategories || loadingEditResource} type="submit" variant="contained"
                  onClick={() => { resubmitRequested.current = false; }}>
                  {isEditMode ? t("form.saveButton") : t("form.addButton")}
                </Button>
                {errorMessage ? (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {errorMessage}
                  </Alert>
                ) : null}
              </Stack>
            </Form>
          )}
        </Formik>}
      </Box>
    </PageContainer>
  );
}
