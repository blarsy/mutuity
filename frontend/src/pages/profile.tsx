import { useEffect, useState } from "react";
import { reportWriteError } from "../monitoring/writeErrors";
import { useMutation, useQuery } from "@apollo/client/react";
import { useRouter } from "next/router";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography
} from "@mui/material";
import { useTranslation } from "react-i18next";

import { useAuth } from "../features/auth/AuthProvider";
import { useRequireAuth } from "../features/auth/requireAuth";
import { ChangePasswordDialog } from "../features/auth/ChangePasswordDialog";
import {
  ACCOUNT_PROFILE_QUERY,
  CURRENT_ACCOUNT_EMAIL_QUERY,
  DELETE_MY_ACCOUNT_MUTATION,
  REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION,
  UPDATE_ACCOUNT_PROFILE_MUTATION
} from "../features/profile/profile.queries";
import { normalizeCoordinate } from "../features/profile/profileCoordinates";
import { LocationPicker } from "../components/LocationPicker";
import { PageContainer } from "../components/PageContainer";
import { SingleImageUploadField } from "../components/SingleImageUploadField";
import { getUserFacingGraphQLErrorMessage } from "../services/graphql/errorMessages";

type ProfileLinkType = "website" | "facebook" | "instagram" | "x";

type ProfileLink = {
  url: string;
  label: string;
  type: ProfileLinkType;
};

type AccountProfileData = {
  accountById: {
    id: string;
    displayName: string | null;
    bio: string | null;
    location: string | null;
    latitude: number | string | null;
    longitude: number | string | null;
    avatarUrl: string | null;
    preferredLanguage: "en" | "fr" | null;
    profileLinks: ProfileLink[] | null;
  } | null;
};

type PreferredLanguage = "en" | "fr";

type CurrentAccountEmailData = {
  currentAccountEmail: string | null;
};

const EMAIL_FORMAT_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PROFILE_LINK_TYPE_OPTIONS: Array<{ value: ProfileLinkType; label: string }> = [
  { value: "website", label: "linkTypes.website" },
  { value: "facebook", label: "linkTypes.facebook" },
  { value: "instagram", label: "linkTypes.instagram" },
  { value: "x", label: "linkTypes.x" }
];

function createEmptyProfileLink(): ProfileLink {
  return {
    url: "",
    label: "",
    type: "website"
  };
}

export default function ProfilePage() {
  const router = useRouter();
  const { session, refreshSession, signOut } = useAuth();
  const { isAuthenticated, isChecking, isRedirecting } = useRequireAuth();
  const { t, i18n } = useTranslation("profile");
  const accountId = session.account?.id ?? null;
  const { data, loading, error, refetch } = useQuery<AccountProfileData>(ACCOUNT_PROFILE_QUERY, {
    skip: !accountId,
    variables: { accountId }
  });
  const { data: emailData, refetch: refetchCurrentEmail } = useQuery<CurrentAccountEmailData>(CURRENT_ACCOUNT_EMAIL_QUERY, {
    skip: !accountId
  });
  const [updateProfile, { loading: saving, error: saveError }] = useMutation(UPDATE_ACCOUNT_PROFILE_MUTATION);
  const [deleteMyAccount, { loading: deleting, error: deleteError }] = useMutation(DELETE_MY_ACCOUNT_MUTATION);
  const [requestAccountEmailChange, { loading: requestingEmailChange }] = useMutation(REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [location, setLocation] = useState("");
  const [latitude, setLatitude] = useState<number | "">("");
  const [longitude, setLongitude] = useState<number | "">("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>("fr");
  const [profileLinks, setProfileLinks] = useState<ProfileLink[]>([]);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);
  const [followupError, setFollowupError] = useState<string | null>(null);
  const [deleteFollowupError, setDeleteFollowupError] = useState<string | null>(null);
  const [passwordSuccessMessage, setPasswordSuccessMessage] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [changePasswordDialogOpen, setChangePasswordDialogOpen] = useState(false);
  const [currentEmail, setCurrentEmail] = useState("");
  const [emailDraft, setEmailDraft] = useState("");
  const [pendingEmailChangeAddress, setPendingEmailChangeAddress] = useState<string | null>(null);
  const [emailChangeError, setEmailChangeError] = useState<string | null>(null);
  const errorMessage = getUserFacingGraphQLErrorMessage(error);
  const saveErrorMessage = followupError ?? getUserFacingGraphQLErrorMessage(saveError);
  const deleteErrorMessage = deleteFollowupError ?? getUserFacingGraphQLErrorMessage(deleteError);

  useEffect(() => {
    const nextEmail = emailData?.currentAccountEmail ?? "";
    setCurrentEmail(nextEmail);
    setEmailDraft(nextEmail);
  }, [emailData?.currentAccountEmail]);

  const canRequestEmailChange =
    emailDraft.trim().length > 0 &&
    emailDraft.trim().toLowerCase() !== currentEmail.trim().toLowerCase() &&
    EMAIL_FORMAT_PATTERN.test(emailDraft.trim());

  const handleRequestEmailChange = async () => {
    const trimmedDraft = emailDraft.trim();

    if (!EMAIL_FORMAT_PATTERN.test(trimmedDraft)) {
      setEmailChangeError(t("emailChange.invalidEmail"));
      return;
    }

    setEmailChangeError(null);
    setPendingEmailChangeAddress(null);

    try {
      await requestAccountEmailChange({ variables: { newIdentifier: trimmedDraft } });
      setPendingEmailChangeAddress(trimmedDraft);
      setEmailDraft(currentEmail);
      void refetchCurrentEmail().catch(() => undefined);
    } catch {
      setEmailChangeError(t("emailChange.error"));
    }
  };

  useEffect(() => {
    const profile = data?.accountById;

    if (!profile) {
      return;
    }

    setDisplayName(profile.displayName ?? "");
    setBio(profile.bio ?? "");
    setLocation(profile.location ?? "");
    setLatitude(normalizeCoordinate(profile.latitude, ""));
    setLongitude(normalizeCoordinate(profile.longitude, ""));
    setAvatarUrl(profile.avatarUrl ?? "");
    setPreferredLanguage(profile.preferredLanguage === "en" ? "en" : "fr");
    setProfileLinks(
      Array.isArray(profile.profileLinks)
        ? profile.profileLinks.map(link => ({
            url: typeof link?.url === "string" ? link.url : "",
            label: typeof link?.label === "string" ? link.label : "",
            type: link?.type === "facebook" || link?.type === "instagram" || link?.type === "x" ? link.type : "website"
          }))
        : []
    );
  }, [data?.accountById]);

  const handleSave = async () => {
    if (!accountId) {
      return;
    }

    setSaveSuccessMessage(null);
    setFollowupError(null);

    try {
      await updateProfile({
        variables: {
          accountId,
          patch: {
            displayName: displayName.trim() || null,
            bio: bio.trim() || null,
            location: location.trim() || null,
            latitude: latitude === "" ? null : latitude,
            longitude: longitude === "" ? null : longitude,
            avatarUrl: avatarUrl.trim() || null,
            preferredLanguage,
            profileLinks: profileLinks
              .map(link => ({
                url: link.url.trim(),
                label: link.label.trim(),
                type: link.type
              }))
              .filter(link => link.url)
          }
        }
      });
    } catch {
      // The mutation error is rendered beside the save button.
      return;
    }

    try {
      if (i18n.language !== preferredLanguage) {
        await i18n.changeLanguage(preferredLanguage);
      }
      if (typeof window !== "undefined") {
        window.localStorage.setItem("mutuity-language", preferredLanguage);
      }
      await Promise.all([refetch(), refreshSession()]);
      setSaveSuccessMessage(t("successUpdated"));
    } catch (error) {
      reportWriteError("profile-save-failed", error);
      setFollowupError(t("errors.genericRetry", { ns: "common" }));
    }
  };

  const handleDeleteAccount = async () => {
    setDeleteFollowupError(null);
    try {
      await deleteMyAccount();
    } catch {
      // The mutation error is rendered in the confirmation dialog.
      return;
    }
    try {
      await signOut();
      await router.replace("/");
    } catch (error) {
      reportWriteError("account-delete-failed", error);
      setDeleteFollowupError(t("errors.genericRetry", { ns: "common" }));
    }
  };

  if (!isAuthenticated) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Typography component="h1" gutterBottom variant="h4">
            {t("title")}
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
        <Stack spacing={3}>
          <Box>
            <Typography component="h1" gutterBottom variant="h4">
              {t("title")}
            </Typography>
            <Typography color="text.secondary">
              {t("subtitle")}
            </Typography>
          </Box>

          <SingleImageUploadField
            alt={displayName || session.account?.displayName || "Profile avatar"}
            circular
            imageUrl={avatarUrl || null}
            onImageChanged={setAvatarUrl}
            onImageRemoved={() => setAvatarUrl("")}
          />

          {loading ? <Alert severity="info">{t("loading")}</Alert> : null}
          {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

          <Card variant="outlined">
            <CardContent>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <Stack flexBasis="50%" gap={2}>
                  <TextField label={t("fields.displayName")} onChange={event => setDisplayName(event.target.value)} value={displayName} />
                  <TextField
                    label={t("fields.email")}
                    onChange={event => {
                      setEmailDraft(event.target.value);
                      setEmailChangeError(null);
                    }}
                    type="email"
                    value={emailDraft}
                  />
                  {emailChangeError ? <Alert severity="error">{emailChangeError}</Alert> : null}
                  {pendingEmailChangeAddress ? (
                    <Alert severity="info">{t("emailChange.pendingNote", { email: pendingEmailChangeAddress })}</Alert>
                  ) : null}
                  {canRequestEmailChange ? (
                    <Stack direction="row" justifyContent="flex-end">
                      <Button disabled={requestingEmailChange} onClick={() => void handleRequestEmailChange()} variant="outlined">
                        {t("emailChange.sendConfirmationButton")}
                      </Button>
                    </Stack>
                  ) : null}
                  <TextField
                    label={t("fields.bio")}
                    minRows={3}
                    multiline
                    onChange={event => setBio(event.target.value)}
                    value={bio}
                  />
                  <TextField
                    select
                    label={t("fields.language")}
                    onChange={event => {
                      const nextLanguage = event.target.value === "en" ? "en" : "fr";
                      setPreferredLanguage(nextLanguage);
                    }}
                    value={preferredLanguage}
                  >
                    <MenuItem value="fr">{t("languages.fr")}</MenuItem>
                    <MenuItem value="en">{t("languages.en")}</MenuItem>
                  </TextField>

                  <Stack spacing={1.5}>
                    <Stack alignItems="center" direction="row" justifyContent="space-between" spacing={2}>
                      <Typography variant="subtitle1">{t("profileLinksTitle")}</Typography>
                      <Button onClick={() => setProfileLinks(current => [...current, createEmptyProfileLink()])} variant="outlined">
                        {t("addLink")}
                      </Button>
                    </Stack>

                    {profileLinks.length === 0 ? (
                      <Alert severity="info">{t("noLinksYet")}</Alert>
                    ) : (
                      profileLinks.map((link, index) => (
                        <Card key={`profile-link-${index}`} variant="outlined">
                          <CardContent>
                            <Stack spacing={1.5}>
                              <TextField
                                select
                                label={t("fields.linkType")}
                                onChange={event => {
                                  const nextType = event.target.value as ProfileLinkType;
                                  setProfileLinks(current =>
                                    current.map((item, itemIndex) => (itemIndex === index ? { ...item, type: nextType } : item))
                                  );
                                }}
                                value={link.type}
                              >
                                {PROFILE_LINK_TYPE_OPTIONS.map(option => (
                                  <MenuItem key={option.value} value={option.value}>
                                    {t(option.label)}
                                  </MenuItem>
                                ))}
                              </TextField>
                              <TextField
                                label={t("fields.caption")}
                                onChange={event => {
                                  const nextLabel = event.target.value;
                                  setProfileLinks(current =>
                                    current.map((item, itemIndex) => (itemIndex === index ? { ...item, label: nextLabel } : item))
                                  );
                                }}
                                placeholder={t("fields.captionPlaceholder")}
                                value={link.label}
                              />
                              <TextField
                                label={t("fields.url")}
                                onChange={event => {
                                  const nextUrl = event.target.value;
                                  setProfileLinks(current =>
                                    current.map((item, itemIndex) => (itemIndex === index ? { ...item, url: nextUrl } : item))
                                  );
                                }}
                                placeholder={t("fields.urlPlaceholder")}
                                value={link.url}
                              />
                              <Stack direction="row" justifyContent="flex-end">
                                <Button
                                  color="error"
                                  onClick={() => setProfileLinks(current => current.filter((_, itemIndex) => itemIndex !== index))}
                                >
                                  {t("removeLink")}
                                </Button>
                              </Stack>
                            </Stack>
                          </CardContent>
                        </Card>
                      ))
                    )}
                  </Stack>
                </Stack>
                <Stack flexBasis="50%">
                  <LocationPicker
                    value={{
                      address: location,
                      latitude,
                      longitude
                    }}
                    addressLabel={t("fields.location")}
                    onClear={() => {
                      setLocation("");
                      setLatitude("");
                      setLongitude("");
                    }}
                    onChange={(loc) => {
                      setLocation(loc.address);
                      setLatitude(loc.latitude);
                      setLongitude(loc.longitude);
                    }}
                  />
                </Stack>
              </Stack>
              <Stack marginTop={2} spacing={2}>
                {saveErrorMessage ? <Alert severity="error">{saveErrorMessage}</Alert> : null}
                {saveSuccessMessage ? <Alert severity="success">{saveSuccessMessage}</Alert> : null}
                <Stack direction="row" justifyContent="flex-end">
                  <Button disabled={saving || loading} onClick={() => void handleSave()} variant="contained">
                    {saving ? t("savingButton") : t("saveButton")}
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>

          <Card variant="outlined">
            <CardContent>
              <Stack spacing={2}>
                <Box>
                  <Typography variant="h6">
                    {t("security.title")}
                  </Typography>
                  <Typography color="text.secondary" variant="body2">
                    {t("security.description")}
                  </Typography>
                </Box>
                {passwordSuccessMessage ? <Alert severity="success">{passwordSuccessMessage}</Alert> : null}
                <Stack direction="row" justifyContent="flex-end">
                  <Button
                    data-testid="change-password-button"
                    onClick={() => {
                      setPasswordSuccessMessage(null);
                      setChangePasswordDialogOpen(true);
                    }}
                    variant="outlined"
                  >
                    {t("security.changePasswordButton")}
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>

          <Card sx={{ borderColor: "error.main" }} variant="outlined">
            <CardContent>
              <Stack spacing={2}>
                <Box>
                  <Typography color="error.main" variant="h6">
                    {t("dangerZone.title")}
                  </Typography>
                  <Typography color="text.secondary" variant="body2">
                    {t("dangerZone.description")}
                  </Typography>
                </Box>
                <Stack direction="row" justifyContent="flex-end">
                  <Button
                    color="error"
                    onClick={() => {
                      setDeleteConfirmChecked(false);
                      setDeleteDialogOpen(true);
                    }}
                    variant="outlined"
                  >
                    {t("dangerZone.deleteAccountButton")}
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      </Box>

      <Dialog
        fullWidth
        maxWidth="sm"
        onClose={() => {
          if (!deleting) {
            setDeleteDialogOpen(false);
          }
        }}
        open={deleteDialogOpen}
      >
        <DialogTitle>{t("dangerZone.dialogTitle")}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2">{t("dangerZone.dialogDescription")}</Typography>
            <Typography component="ul" sx={{ m: 0, pl: 3 }} variant="body2">
              <li>{t("dangerZone.consequences.signOut")}</li>
              <li>{t("dangerZone.consequences.anonymization")}</li>
              <li>{t("dangerZone.consequences.irreversible")}</li>
            </Typography>
            <FormControlLabel
              control={
                <Checkbox
                  checked={deleteConfirmChecked}
                  disabled={deleting}
                  onChange={event => setDeleteConfirmChecked(event.target.checked)}
                />
              }
              label={t("dangerZone.confirmLabel")}
            />
          </Stack>
        </DialogContent>
        {deleteErrorMessage ? (
          <Box sx={{ px: 3, pb: 1 }}>
            <Alert severity="error">{deleteErrorMessage}</Alert>
          </Box>
        ) : null}
        <DialogActions>
          <Button
            disabled={deleting}
            onClick={() => {
              setDeleteDialogOpen(false);
            }}
          >
            {t("dangerZone.cancelButton")}
          </Button>
          <Button
            color="error"
            disabled={!deleteConfirmChecked || deleting}
            onClick={() => {
              void handleDeleteAccount();
            }}
            variant="contained"
          >
            {deleting ? t("dangerZone.deletingButton") : t("dangerZone.confirmDeleteButton")}
          </Button>
        </DialogActions>
      </Dialog>

      <ChangePasswordDialog
        onClose={() => {
          setChangePasswordDialogOpen(false);
        }}
        onSuccess={() => {
          setPasswordSuccessMessage(t("changePassword.success", { ns: "auth" }));
        }}
        open={changePasswordDialogOpen}
      />
    </PageContainer>
  );
}
