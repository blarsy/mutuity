import { reportWriteError } from "../../monitoring/writeErrors";
import { useMutation } from "@apollo/client/react";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { Form, Formik } from "formik";
import { useRouter } from "next/router";
import { useTranslation } from "react-i18next";
import { CREATE_CAMPAIGN_MUTATION, CREATE_CAMPAIGN_MUTATION_LEGACY } from "./campaigns.queries";
import { useRequireAuth } from "../../features/auth/requireAuth";
import { getUserFacingGraphQLErrorMessage } from "../../services/graphql/errorMessages";
import { RichTextEditor } from "../../components/richText/RichTextEditor";
import { ImageUploadField } from "../../components/ImageUploadField";
import {
  createCampaignInitialValues,
  createCampaignValidationSchema,
  type CreateCampaignValues
} from "./createCampaign.validation";
import type { CreateCampaignMutation, CreateCampaignMutationVariables, CreateCampaignLegacyMutation, CreateCampaignLegacyMutationVariables } from "../../graphql/generated";
import { PageContainer } from "../../components/PageContainer";
import { DateTimePickerField } from "../../components/DateTimePickerField";

function isUnsupportedCampaignImageFieldError(error: unknown) {
  const maybeError = error as {
    graphQLErrors?: Array<{
      message?: string;
    }>;
  };
  const messages = maybeError.graphQLErrors?.map(item => item.message ?? "") ?? [];
  return messages.some(message =>
    message.includes('Field "imageUrl" is not defined by type "CreateCampaignInput"')
    || message.includes('Cannot query field "imageUrl" on type "Campaign"')
  );
}

export default function CreateCampaignPage() {
  const { t } = useTranslation("campaigns");
  const router = useRouter();
  const [createCampaign, { loading, error }] = useMutation<
    CreateCampaignMutation,
    CreateCampaignMutationVariables
  >(CREATE_CAMPAIGN_MUTATION);
  const [createCampaignLegacy, {
    loading: legacyLoading,
    error: legacyError
  }] = useMutation<
    CreateCampaignMutation,
    Omit<CreateCampaignMutationVariables, "imageUrl">
  >(CREATE_CAMPAIGN_MUTATION_LEGACY);
  const { isAuthenticated, isChecking, isRedirecting } = useRequireAuth();
  const mutationError = legacyError ?? error;
  const errorMessage = getUserFacingGraphQLErrorMessage(mutationError);

  const submit = async (values: CreateCampaignValues) => {
    const baseVariables = {
      title: values.title.trim(),
      theme: values.theme.trim(),
      description: values.description.trim(),
      managerNoteFromCreator: values.managerNoteFromCreator.trim() || undefined,
      rewardsMultiplier: values.rewardsMultiplier,
      airdropAmount: values.airdropAmount,
      startAt: new Date(values.startAt).toISOString(),
      airdropAt: new Date(values.airdropAt).toISOString(),
      endAt: new Date(values.endAt).toISOString()
    };

    try {
      await createCampaign({
        context: { deferWriteErrorReporting: true },
        variables: {
          ...baseVariables,
          imageUrl: values.imageUrls[0] ?? undefined
        }
      });
    } catch (submitError) {
      if (!isUnsupportedCampaignImageFieldError(submitError)) {
        throw submitError;
      }

      await createCampaignLegacy({ variables: baseVariables, context: { deferWriteErrorReporting: true } });
    }
  };

  if (!isAuthenticated) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Typography component="h1" gutterBottom variant="h4">
            {t("create.title")}
          </Typography>
          <Alert severity="info">
            {isChecking ? t("authGuard.checking", { ns: "common" }) : isRedirecting ? t("authGuard.redirecting", { ns: "common" }) : t("authGuard.signInRequired", { ns: "common" })}
          </Alert>
        </Box>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Box sx={{ py: 6 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          {t("create.title")}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {t("create.subtitle")}
        </Typography>

        {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
        <Formik
          initialValues={createCampaignInitialValues}
          validationSchema={createCampaignValidationSchema}
          onSubmit={async (values, helpers) => {
            try {
              await submit(values);
              await router.push("/app/campaigns");
            } catch (error) {
              reportWriteError("campaign-save-failed", error);
              helpers.setStatus(t("errors.genericRetry", { ns: "common" }));
            } finally {
              helpers.setSubmitting(false);
            }
          }}
        >
          {({ values, errors, touched, handleChange, handleBlur, isSubmitting, setFieldTouched, setFieldValue, status }) => (
            <Form>
              <Stack spacing={2}>
                {status ? <Alert severity="error">{status}</Alert> : null}
                <TextField
                  name="title"
                  label={t("create.fields.title")}
                  value={values.title}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={Boolean(touched.title && errors.title)}
                  helperText={touched.title ? errors.title : ""}
                  required
                />
                <RichTextEditor
                  error={Boolean(touched.theme && errors.theme)}
                  helperText={touched.theme ? errors.theme : t("create.fields.themeHelper")}
                  label={t("create.fields.theme")}
                  onBlur={() => {
                    void setFieldTouched("theme", true, true);
                  }}
                  onChange={nextValue => {
                    void setFieldValue("theme", nextValue, true);
                  }}
                  placeholder={t("create.fields.theme")}
                  value={values.theme}
                />
                <TextField
                  name="description"
                  label={t("create.fields.description")}
                  value={values.description}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={Boolean(touched.description && errors.description)}
                  helperText={touched.description ? errors.description : t("create.fields.descriptionHelper")}
                  required
                  multiline
                  minRows={2}
                />
                <ImageUploadField
                  imageUrls={values.imageUrls}
                  label={t("create.fields.image")}
                  onImageAdded={(url) => {
                    void setFieldValue("imageUrls", [url]);
                  }}
                  onImageRemoved={(index) => {
                    void setFieldValue(
                      "imageUrls",
                      values.imageUrls.filter((_, i) => i !== index),
                    );
                  }}
                />
                <TextField
                  name="managerNoteFromCreator"
                  label={t("create.fields.noteForManager")}
                  value={values.managerNoteFromCreator}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  multiline
                  minRows={3}
                />
                <TextField
                  name="rewardsMultiplier"
                  label={t("create.fields.rewardsMultiplier")}
                  type="number"
                  value={values.rewardsMultiplier}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={Boolean(touched.rewardsMultiplier && errors.rewardsMultiplier)}
                  helperText={touched.rewardsMultiplier ? errors.rewardsMultiplier : ""}
                  required
                  inputProps={{ min: 5, max: 10 }}
                />
                <TextField
                  name="airdropAmount"
                  label={t("create.fields.airdropAmount")}
                  type="number"
                  value={values.airdropAmount}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  error={Boolean(touched.airdropAmount && errors.airdropAmount)}
                  helperText={touched.airdropAmount ? errors.airdropAmount : ""}
                  required
                  inputProps={{ min: 3000, max: 8000 }}
                />
                <DateTimePickerField
                  name="startAt"
                  label={t("create.fields.startDatetime")}
                  value={values.startAt}
                  onChange={value => { void setFieldValue("startAt", value); }}
                  onBlur={handleBlur}
                  error={Boolean(touched.startAt && errors.startAt)}
                  helperText={touched.startAt ? errors.startAt : ""}
                  required
                  InputLabelProps={{ shrink: true }}
                />
                <DateTimePickerField
                  name="airdropAt"
                  label={t("create.fields.airdropDatetime")}
                  value={values.airdropAt}
                  onChange={value => { void setFieldValue("airdropAt", value); }}
                  onBlur={handleBlur}
                  error={Boolean(touched.airdropAt && errors.airdropAt)}
                  helperText={touched.airdropAt ? errors.airdropAt : ""}
                  required
                  InputLabelProps={{ shrink: true }}
                />
                <DateTimePickerField
                  name="endAt"
                  label={t("create.fields.endDatetime")}
                  value={values.endAt}
                  onChange={value => { void setFieldValue("endAt", value); }}
                  onBlur={handleBlur}
                  error={Boolean(touched.endAt && errors.endAt)}
                  helperText={touched.endAt ? errors.endAt : ""}
                  required
                  InputLabelProps={{ shrink: true }}
                />

                <Button type="submit" variant="contained" disabled={isSubmitting || loading || legacyLoading}>
                  {t("create.submitButton")}
                </Button>
              </Stack>
            </Form>
          )}
        </Formik>
      </Box>
    </PageContainer>
  );
}
