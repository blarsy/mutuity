import Link from "next/link";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@apollo/client/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { TypedDocumentNode } from "@apollo/client";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";

import { useRequireAdmin } from "../auth/requireAdmin";
import { getUserFacingGraphQLErrorMessage } from "../../services/graphql/errorMessages";
import { RichTextContent } from "../../components/richText/RichTextContent";
import { PageContainer } from "../../components/PageContainer";
import { DateTimePickerField } from "../../components/DateTimePickerField";
import {
  APPROVE_CAMPAIGN_MUTATION,
} from "../campaigns/campaigns.queries";
import {
  ADD_CAMPAIGN_MODERATION_NOTE_MUTATION,
  CAMPAIGN_MODERATION_HISTORY_QUERY
} from "../campaigns/campaignModeration.queries";
import { CampaignModerationHistory } from "../campaigns/CampaignModerationHistory";
import {
  ADMIN_CREATE_GRANT_MUTATION,
  ADMIN_GET_CAMPAIGN_DETAILS_QUERY,
  ADMIN_GET_MAIL_CONTENT_MUTATION,
  ADMIN_LIST_ACCOUNTS_QUERY,
  ADMIN_LIST_BIDS_QUERY,
  ADMIN_LIST_CAMPAIGNS_QUERY,
  ADMIN_LIST_CLAIMS_QUERY,
  ADMIN_LIST_GRANTS_QUERY,
  ADMIN_LIST_LOGS_QUERY,
  ADMIN_LIST_MAILS_QUERY,
  ADMIN_LIST_NOTIFICATIONS_QUERY,
  ADMIN_LIST_NEEDS_QUERY,
  ADMIN_LIST_RESOURCES_QUERY,
  ADMIN_LIST_SUPPORT_REPORTS_QUERY,
  ADMIN_RESEND_MAIL_MUTATION
} from "./adminSupport.queries";
import { resolveCampaignModerationPrefill } from "./adminCampaignFilters";
import { SupportReportDetails } from "./SupportReportDetails";
import { formatSiteDateTime } from "../shared/publicDateTime";
import i18n from "../../i18n";

const PAGE_SIZE = 25;

type AdminSectionKey =
  | "accounts"
  | "bids"
  | "resources"
  | "needs"
  | "claims"
  | "notifications"
  | "mails"
  | "campaigns"
  | "grants"
  | "reports"
  | "logs";

type AdminRecord = Record<string, unknown>;

type AdminConnection = {
  totalCount?: number;
  nodes: AdminRecord[];
};

type AdminListQueryData = Record<string, AdminConnection | undefined>;

type AdminListQueryVariables = {
  pSearch?: string;
  pStatus?: string | null;
  pLimit: number;
  pOffset: number;
};

const CAMPAIGN_MODERATION_STATUSES: { value: string; label: string }[] = [
  { value: "PENDING", label: "Pending" },
  { value: "AWAITING_ADAPTATION", label: "Awaiting adaptation" },
  { value: "APPROVED", label: "Approved" },
];

type AdminQueryDocument = TypedDocumentNode<AdminListQueryData, AdminListQueryVariables>;

type AdminColumn = {
  key: string;
  label: string;
  render: (row: AdminRecord, locale: string) => ReactNode;
};

type AdminSectionConfig = {
  key: AdminSectionKey;
  title: string;
  searchLabel: string;
  searchPlaceholder: string;
  connectionKey: string;
  query: AdminQueryDocument;
  columns: AdminColumn[];
  actions?: (row: AdminRecord) => ReactNode;
  pageActions?: () => ReactNode;
};

function asString(value: unknown) {
  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number") {
    return String(value);
  }

  return "";
}

function renderDate(value: unknown, locale: string) {
  const text = asString(value);

  if (!text) {
    return "-";
  }

  return formatSiteDateTime(text, locale);
}

function renderJson(value: unknown) {
  if (value == null) {
    return "-";
  }

  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function renderCampaignField(label: string, value: unknown) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { xs: "flex-start", sm: "baseline" } }}>
      <Typography sx={{ minWidth: 180 }} variant="subtitle2">
        {label}
      </Typography>
      <Typography sx={{ wordBreak: "break-word" }} variant="body2">
        {typeof value === "string" && value.trim() === "" ? "-" : renderJson(value)}
      </Typography>
    </Stack>
  );
}

function MailRowActions({ row }: { row: AdminRecord }) {
  const mailId = asString(row.id);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sendSuccess, setSendSuccess] = useState(false);

  const [getMailContent, { loading: contentLoading, data: contentData, error: contentError }] =
    useMutation<{ adminGetMailContent: { string: string | null } }>(ADMIN_GET_MAIL_CONTENT_MUTATION);

  const [resendMail, { loading: resendLoading, error: resendError }] =
    useMutation(ADMIN_RESEND_MAIL_MUTATION);

  function handleViewContent() {
    setDialogOpen(true);
    void getMailContent({ variables: { pMailId: mailId } });
  }

  async function handleSendAgain() {
    setSendSuccess(false);

    try {
      await resendMail({ variables: { pMailId: mailId } });
      setSendSuccess(true);
    } catch {
      // error surfaced via resendError
    }
  }

  const htmlContent = contentData?.adminGetMailContent?.string ?? null;
  const contentErrorMessage = getUserFacingGraphQLErrorMessage(contentError);
  const resendErrorMessage = getUserFacingGraphQLErrorMessage(resendError);

  return (
    <>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" onClick={handleViewContent}>View content</Button>
        <Button
          disabled={resendLoading}
          size="small"
          variant="outlined"
          onClick={() => { void handleSendAgain(); }}
        >
          {resendLoading ? <CircularProgress size={14} /> : "Send again"}
        </Button>
      </Stack>

      {resendErrorMessage ? (
        <Typography color="error" variant="caption">{resendErrorMessage}</Typography>
      ) : null}
      {sendSuccess && !resendLoading ? (
        <Typography color="success.main" variant="caption">Queued for delivery</Typography>
      ) : null}

      <Dialog fullScreen open={dialogOpen} onClose={() => { setDialogOpen(false); }}>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Mail content
          <IconButton aria-label="close" onClick={() => { setDialogOpen(false); }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {contentLoading ? <CircularProgress /> : null}
          {contentErrorMessage ? <Alert severity="error">{contentErrorMessage}</Alert> : null}
          {!contentLoading && !contentErrorMessage && htmlContent ? (
            <iframe
              sandbox="allow-same-origin"
              srcDoc={htmlContent}
              style={{ width: "100%", height: "100%", border: "none", minHeight: "70vh" }}
              title="Mail HTML content"
            />
          ) : null}
          {!contentLoading && !contentErrorMessage && !htmlContent ? (
            <Alert severity="info">No HTML content stored for this mail.</Alert>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function CampaignRowActions({ row }: { row: AdminRecord }) {
  const campaignId = asString(row.id);
  const summary = asString(row.summary);
  const moderationStatus = asString(row.moderationStatus);

  const [infoOpen, setInfoOpen] = useState(false);
  const [moderateOpen, setModerateOpen] = useState(false);
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [noteBody, setNoteBody] = useState("");
  const [approveSuccess, setApproveSuccess] = useState(false);
  const [noteSent, setNoteSent] = useState(false);

  const {
    data: campaignDetailsData,
    loading: campaignDetailsLoading,
    error: campaignDetailsError
  } = useQuery<{
    campaignById: {
      creatorAccountId: string;
      title: string;
      theme: string;
      description: string | null;
      imageUrl: string | null;
      managerNoteFromCreator: string | null;
      rewardsMultiplier: number;
      airdropAmount: number;
      startAt: string;
      airdropAt: string;
      endAt: string;
      moderationStatus: string;
      createdAt: string;
      updatedAt: string;
    } | null;
  }, { campaignId: string }>(ADMIN_GET_CAMPAIGN_DETAILS_QUERY, {
    fetchPolicy: "network-only",
    skip: !infoOpen,
    variables: { campaignId }
  });

  const [addNote, { loading: noteLoading, error: noteError }] = useMutation(
    ADD_CAMPAIGN_MODERATION_NOTE_MUTATION
  );
  const [approveCampaign, { loading: approveLoading, error: approveError }] = useMutation(
    APPROVE_CAMPAIGN_MUTATION
  );

  const noteErrorMessage = getUserFacingGraphQLErrorMessage(noteError);
  const approveErrorMessage = getUserFacingGraphQLErrorMessage(approveError);
  const campaignDetailsErrorMessage = getUserFacingGraphQLErrorMessage(campaignDetailsError);
  const isAlreadyApproved = moderationStatus === "APPROVED" || approveSuccess;
  const campaign = campaignDetailsData?.campaignById ?? null;
  const effectiveModerationStatus = (campaign?.moderationStatus ?? moderationStatus).toUpperCase();
  const isModerationReadOnly = effectiveModerationStatus !== "PENDING" && effectiveModerationStatus !== "AWAITING_ADAPTATION";
  const campaignCreatorName = asString(row.creatorName) || "-";

  async function handleSendNote() {
    if (!noteBody.trim()) return;
    setNoteSent(false);
    try {
      await addNote({
        variables: { campaignId, body: noteBody.trim() },
        refetchQueries: [{ query: CAMPAIGN_MODERATION_HISTORY_QUERY, variables: { campaignId } }],
        awaitRefetchQueries: true
      });
      setNoteBody("");
      setNoteSent(true);
    } catch {
      // error surfaced via noteError
    }
  }

  async function handleApprove() {
    setApproveSuccess(false);
    try {
      await approveCampaign({ variables: { campaignId } });
      setApproveSuccess(true);
      setConfirmApproveOpen(false);
    } catch {
      // error surfaced via approveError
    }
  }

  return (
    <>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" onClick={() => { setInfoOpen(true); }}>
          View info
        </Button>
        <Button size="small" variant="outlined" onClick={() => { setModerateOpen(true); }}>
          Moderate
        </Button>
      </Stack>

      {/* Fullscreen campaign info dialog */}
      <Dialog fullScreen open={infoOpen} onClose={() => { setInfoOpen(false); }}>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Campaign info — {campaign?.title || summary || campaignId}
          <IconButton aria-label="close" onClick={() => { setInfoOpen(false); }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {campaignDetailsLoading ? <CircularProgress /> : null}
          {campaignDetailsErrorMessage ? <Alert severity="error">{campaignDetailsErrorMessage}</Alert> : null}
          {!campaignDetailsLoading && !campaignDetailsErrorMessage && campaign ? (
            <Stack spacing={3} sx={{ pt: 1 }}>
              <Box>
                <Typography sx={{ mb: 1 }} variant="subtitle1">Overview</Typography>
                <Stack spacing={1.25}>
                  <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { xs: "flex-start", sm: "baseline" } }}>
                    <Typography sx={{ minWidth: 180 }} variant="subtitle2">
                      Creator
                    </Typography>
                    <Typography
                      component="a"
                      href={`/accounts/${campaign.creatorAccountId}`}
                      rel="noopener noreferrer"
                      sx={{ color: "primary.main", textDecoration: "underline" }}
                      target="_blank"
                      variant="body2"
                    >
                      {campaignCreatorName}
                    </Typography>
                  </Stack>
                  {renderCampaignField("Moderation status", campaign.moderationStatus)}
                  {renderCampaignField("Created at", renderDate(campaign.createdAt, i18n?.language ?? "en"))}
                  {renderCampaignField("Updated at", renderDate(campaign.updatedAt, i18n?.language ?? "en"))}
                </Stack>
              </Box>

              <Box>
                <Typography sx={{ mb: 1 }} variant="subtitle1">Content</Typography>
                <Stack spacing={1.25}>
                  {campaign.imageUrl ? (
                    <Box
                      sx={{
                        borderRadius: 1,
                        maxWidth: 360,
                        overflow: "hidden",
                        width: "100%"
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <Box
                        alt={campaign.title}
                        component="img"
                        src={campaign.imageUrl}
                        sx={{
                          aspectRatio: "1 / 1",
                          display: "block",
                          objectFit: "cover",
                          width: "100%"
                        }}
                      />
                    </Box>
                  ) : (
                    <Alert severity="info" sx={{ maxWidth: 360 }}>
                      No image provided.
                    </Alert>
                  )}
                  {renderCampaignField("Title", campaign.title)}
                  <Box>
                    <Typography sx={{ mb: 1 }} variant="subtitle2">Theme</Typography>
                    <RichTextContent emptyFallback="No theme stored." html={campaign.theme} />
                  </Box>
                  <Box>
                    <Typography sx={{ mb: 1 }} variant="subtitle2">Description</Typography>
                    <Typography color={campaign.description ? "text.primary" : "text.secondary"} variant="body2">
                      {campaign.description || "No description stored."}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography sx={{ mb: 1 }} variant="subtitle2">Manager note from creator</Typography>
                    <RichTextContent emptyFallback="No manager note stored." html={campaign.managerNoteFromCreator ?? ""} />
                  </Box>
                </Stack>
              </Box>

              <Box>
                <Typography sx={{ mb: 1 }} variant="subtitle1">Scheduling</Typography>
                <Stack spacing={1.25}>
                  {renderCampaignField("Rewards multiplier", campaign.rewardsMultiplier)}
                  {renderCampaignField("Airdrop amount", campaign.airdropAmount)}
                  {renderCampaignField("Start at", renderDate(campaign.startAt, i18n?.language ?? "en"))}
                  {renderCampaignField("Airdrop at", renderDate(campaign.airdropAt, i18n?.language ?? "en"))}
                  {renderCampaignField("End at", renderDate(campaign.endAt, i18n?.language ?? "en"))}
                </Stack>
              </Box>
            </Stack>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Moderation dialog */}
      <Dialog fullWidth maxWidth="xl" open={moderateOpen} onClose={() => { setModerateOpen(false); }}>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Moderate campaign — {summary || campaignId}
          <IconButton aria-label="close" onClick={() => { setModerateOpen(false); }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {!isModerationReadOnly ? (
              <>
                {noteErrorMessage ? <Alert severity="error">{noteErrorMessage}</Alert> : null}
                {noteSent && !noteLoading ? (
                  <Alert severity="success">Moderation note sent.</Alert>
                ) : null}
                <TextField
                  fullWidth
                  label="Moderation note"
                  multiline
                  minRows={3}
                  placeholder="Enter note for campaign creator..."
                  value={noteBody}
                  onChange={event => { setNoteBody(event.target.value); }}
                />
                <Button
                  disabled={noteLoading || !noteBody.trim()}
                  variant="outlined"
                  onClick={() => { void handleSendNote(); }}
                >
                  {noteLoading ? <CircularProgress size={14} /> : "Send note"}
                </Button>

                <Box sx={{ borderTop: 1, borderColor: "divider", pt: 2, mt: 1 }}>
                  {approveErrorMessage ? <Alert severity="error" sx={{ mb: 1 }}>{approveErrorMessage}</Alert> : null}
                  {approveSuccess && !approveLoading ? (
                    <Alert severity="success" sx={{ mb: 1 }}>Campaign approved.</Alert>
                  ) : null}
                  <Button
                    color="success"
                    disabled={approveLoading || isAlreadyApproved}
                    variant="contained"
                    onClick={() => { setConfirmApproveOpen(true); }}
                  >
                    {approveLoading ? <CircularProgress size={14} /> : isAlreadyApproved ? "Already approved" : "Approve campaign"}
                  </Button>
                </Box>
              </>
            ) : null}

            <Box sx={{ borderTop: 1, borderColor: "divider", pt: 2, mt: 1 }}>
              <Typography sx={{ mb: 1 }} variant="subtitle2">Moderation history</Typography>
              <CampaignModerationHistory campaignId={campaignId} />
            </Box>
          </Stack>
        </DialogContent>
      </Dialog>

      <Dialog fullWidth maxWidth="xs" open={confirmApproveOpen} onClose={() => { setConfirmApproveOpen(false); }}>
        <DialogTitle>Approve campaign</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography>Are you sure you want to approve this campaign?</Typography>
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" onClick={() => { setConfirmApproveOpen(false); }}>
                No
              </Button>
              <Button
                color="success"
                disabled={approveLoading}
                variant="contained"
                onClick={() => { void handleApprove(); }}
              >
                {approveLoading ? <CircularProgress size={14} /> : "Yes, approve"}
              </Button>
            </Stack>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

function GrantCreatePageAction() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tokenAmount, setTokenAmount] = useState("");
  const [maxClaims, setMaxClaims] = useState("");
  const [linkedCampaignId, setLinkedCampaignId] = useState("");
  const [targetEmails, setTargetEmails] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [createGrant, { loading, error }] = useMutation(ADMIN_CREATE_GRANT_MUTATION);
  const errorMessage = getUserFacingGraphQLErrorMessage(error);

  function handleClose() {
    setOpen(false);
    setSuccess(false);
    setValidationError(null);
    setTitle("");
    setDescription("");
    setTokenAmount("");
    setMaxClaims("");
    setLinkedCampaignId("");
    setTargetEmails("");
    setExpiresAt("");
  }

  async function handleCreate() {
    setSuccess(false);
    setValidationError(null);
    const amount = parseInt(tokenAmount, 10);
    const maxClaimsValue = maxClaims.trim() ? parseInt(maxClaims, 10) : null;
    const targetEmailList = targetEmails
      .split(/[\n,;]/)
      .map(value => value.trim())
      .filter(Boolean);
    const expiresAtDate = new Date(expiresAt);
    const hasConstraint =
      (maxClaimsValue !== null && !isNaN(maxClaimsValue) && maxClaimsValue > 0)
      || linkedCampaignId.trim().length > 0
      || targetEmailList.length > 0;

    if (!expiresAt || isNaN(expiresAtDate.getTime())) {
      setValidationError("Expiration datetime is required.");
      return;
    }

    if (!title.trim() || isNaN(amount) || amount <= 0) return;
    if (maxClaimsValue !== null && (isNaN(maxClaimsValue) || maxClaimsValue <= 0)) {
      setValidationError("Max successful claims must be a positive integer when provided.");
      return;
    }
    if (!hasConstraint) {
      setValidationError(
        "At least one constraint is required: max successful claims, linked campaign id, or target email whitelist."
      );
      return;
    }

    try {
      await createGrant({
        variables: {
          pTitle: title.trim(),
          pDescription: description.trim() || null,
          pAwardedTokenAmount: amount,
          pMaxSuccessfulClaimCount: maxClaimsValue,
          pExpiresAt: expiresAtDate.toISOString(),
          pLinkedCampaignId: linkedCampaignId.trim() || null,
          pTargetEmails: targetEmailList.length > 0 ? targetEmailList : null
        }
      });
      setSuccess(true);
      setValidationError(null);
      setTitle("");
      setDescription("");
      setTokenAmount("");
      setMaxClaims("");
      setLinkedCampaignId("");
      setTargetEmails("");
      setExpiresAt("");
    } catch {
      // error surfaced via errorMessage
    }
  }

  return (
    <>
      <Button size="small" variant="contained" onClick={() => { setOpen(true); }}>
        Create grant
      </Button>

      <Dialog fullWidth maxWidth="sm" open={open} onClose={handleClose}>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Create grant
          <IconButton aria-label="close" onClick={handleClose}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {validationError ? <Alert severity="warning">{validationError}</Alert> : null}
            {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
            {success ? <Alert severity="success">Grant created successfully.</Alert> : null}
            <TextField
              fullWidth
              required
              label="Title"
              value={title}
              onChange={event => { setTitle(event.target.value); }}
            />
            <TextField
              fullWidth
              label="Description"
              multiline
              minRows={2}
              value={description}
              onChange={event => { setDescription(event.target.value); }}
            />
            <TextField
              fullWidth
              required
              label="Awarded Tope amount"
              type="number"
              inputProps={{ min: 1 }}
              value={tokenAmount}
              onChange={event => { setTokenAmount(event.target.value); }}
            />
            <TextField
              fullWidth
              label="Max successful claims (optional)"
              type="number"
              inputProps={{ min: 1 }}
              value={maxClaims}
              onChange={event => { setMaxClaims(event.target.value); }}
            />
            <TextField
              fullWidth
              label="Linked campaign ID (optional)"
              placeholder="Campaign UUID"
              value={linkedCampaignId}
              onChange={event => { setLinkedCampaignId(event.target.value); }}
            />
            <TextField
              fullWidth
              label="Target email whitelist (optional)"
              helperText="One email per line (or comma-separated)."
              multiline
              minRows={2}
              value={targetEmails}
              onChange={event => { setTargetEmails(event.target.value); }}
            />
            <DateTimePickerField
              fullWidth
              required
              label="Expires at"
              value={expiresAt}
              onChange={setExpiresAt}
              InputLabelProps={{ shrink: true }}
            />
            <Button
              disabled={loading || !title.trim() || !tokenAmount.trim() || !expiresAt.trim()}
              variant="contained"
              onClick={() => { void handleCreate(); }}
            >
              {loading ? <CircularProgress size={14} /> : "Create"}
            </Button>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

function LogRowActions({ row }: { row: AdminRecord }) {
  const message = asString(row.message);
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button size="small" variant="outlined" onClick={() => { setOpen(true); }}>
        View message
      </Button>

      <Dialog fullScreen open={open} onClose={() => { setOpen(false); }}>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Log message
          <IconButton aria-label="close" onClick={() => { setOpen(false); }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "monospace" }}>
            {message || "(empty)"}
          </Typography>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SupportReportRowActions({ row }: { row: AdminRecord }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button size="small" variant="outlined" onClick={() => { setOpen(true); }}>
        View report
      </Button>
      <Dialog fullWidth maxWidth="md" open={open} onClose={() => { setOpen(false); }}>
        <DialogTitle sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Support report
          <IconButton aria-label="Close report" onClick={() => { setOpen(false); }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <SupportReportDetails report={row} />
        </DialogContent>
      </Dialog>
    </>
  );
}

const ADMIN_SECTION_ORDER: AdminSectionKey[] = [
  "accounts",
  "bids",
  "resources",
  "needs",
  "claims",
  "notifications",
  "mails",
  "campaigns",
  "grants",
  "reports",
  "logs"
];

const ADMIN_SECTIONS: Record<AdminSectionKey, AdminSectionConfig> = {
  accounts: {
    key: "accounts",
    title: "Admin Support - Accounts",
    searchLabel: "Search by account name or email",
    searchPlaceholder: "Type a name or email",
    connectionKey: "adminListAccounts",
    query: ADMIN_LIST_ACCOUNTS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "name", label: "Name", render: row => asString(row.name) || "-" },
      { key: "email", label: "Email", render: row => asString(row.email) || "-" },
      { key: "language", label: "Language", render: row => asString(row.language) || "-" },
      { key: "tokenAmount", label: "Topes", render: row => asString(row.tokenAmount) || "0" },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "address", label: "Address", render: row => asString(row.address) || "-" }
    ]
  },
  bids: {
    key: "bids",
    title: "Admin Support - Bids",
    searchLabel: "Search by bidder, receiver, or resource title",
    searchPlaceholder: "Type bidder name, receiver name, or resource title",
    connectionKey: "adminListBids",
    query: ADMIN_LIST_BIDS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "bidderName", label: "Bidder", render: row => asString(row.bidderName) || "-" },
      { key: "receiverName", label: "Receiver", render: row => asString(row.receiverName) || "-" },
      { key: "resourceTitle", label: "Resource", render: row => asString(row.resourceTitle) || "-" },
      { key: "intensity", label: "Intensity", render: row => asString(row.intensity) || "-" },
      { key: "tokenAmount", label: "Topes", render: row => asString(row.tokenAmount) || "0" },
      { key: "status", label: "Status", render: row => asString(row.status) || "-" },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "expirationDatetime", label: "Expires", render: (row, locale) => renderDate(row.expirationDatetime, locale) }
    ]
  },
  resources: {
    key: "resources",
    title: "Admin Support - Resources",
    searchLabel: "Search by title or creator",
    searchPlaceholder: "Type a title, description term, or creator name",
    connectionKey: "adminListResources",
    query: ADMIN_LIST_RESOURCES_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "title", label: "Title", render: row => asString(row.title) || "-" },
      { key: "creatorName", label: "Creator", render: row => asString(row.creatorName) || "-" },
      { key: "intensity", label: "Intensity", render: row => asString(row.intensity) || "-" },
      { key: "tokenAmount", label: "Topes", render: row => asString(row.tokenAmount) || "0" },
      { key: "imageCount", label: "Images", render: row => asString(row.imageCount) || "0" },
      { key: "location", label: "Location", render: row => asString(row.location) || "-" },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "expirationDatetime", label: "Expires", render: (row, locale) => renderDate(row.expirationDatetime, locale) }
    ]
  },
  needs: {
    key: "needs",
    title: "Admin Support - Needs",
    searchLabel: "Search by need title or creator",
    searchPlaceholder: "Type a need title or creator name",
    connectionKey: "adminListNeeds",
    query: ADMIN_LIST_NEEDS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "title", label: "Title", render: row => asString(row.title) || "-" },
      { key: "creatorName", label: "Creator", render: row => asString(row.creatorName) || "-" },
      { key: "intensity", label: "Intensity", render: row => asString(row.intensity) || "-" },
      { key: "tokenAmount", label: "Topes", render: row => asString(row.tokenAmount) || "0" },
      { key: "location", label: "Location", render: row => asString(row.location) || "-" },
      { key: "isActive", label: "Active", render: row => row.isActive === true ? "Yes" : "No" },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "expirationDatetime", label: "Expires", render: (row, locale) => renderDate(row.expirationDatetime, locale) }
    ]
  },
  claims: {
    key: "claims",
    title: "Admin Support - Claims",
    searchLabel: "Search by claimer, need creator, or need title",
    searchPlaceholder: "Type a claimer, need creator, or need title",
    connectionKey: "adminListClaims",
    query: ADMIN_LIST_CLAIMS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "claimerName", label: "Claimer", render: row => asString(row.claimerName) || "-" },
      { key: "needCreatorName", label: "Need creator", render: row => asString(row.needCreatorName) || "-" },
      { key: "needTitle", label: "Need", render: row => asString(row.needTitle) || "-" },
      { key: "status", label: "Status", render: row => asString(row.status) || "-" },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "updatedAt", label: "Updated", render: (row, locale) => renderDate(row.updatedAt, locale) },
      { key: "settledAt", label: "Settled", render: (row, locale) => renderDate(row.settledAt, locale) }
    ]
  },
  notifications: {
    key: "notifications",
    title: "Admin Support - Notifications",
    searchLabel: "Search by account name or notification content",
    searchPlaceholder: "Type account name or payload term",
    connectionKey: "adminListNotifications",
    query: ADMIN_LIST_NOTIFICATIONS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "accountName", label: "Account", render: row => asString(row.accountName) || "-" },
      { key: "data", label: "Data", render: row => renderJson(row.data) },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "readAt", label: "Read", render: (row, locale) => renderDate(row.readAt, locale) }
    ]
  },
  mails: {
    key: "mails",
    title: "Admin Support - Mails",
    searchLabel: "Search by email, recipient name, or subject",
    searchPlaceholder: "Type recipient email, account, or subject",
    connectionKey: "adminListMails",
    query: ADMIN_LIST_MAILS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "email", label: "Email", render: row => asString(row.email) || "-" },
      { key: "subject", label: "Subject", render: row => asString(row.subject) || "-" },
      {
        key: "recipientAccountName",
        label: "Recipient",
        render: row => asString(row.recipientAccountName) || "-"
      },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) }
    ],
    actions: (row) => <MailRowActions row={row} />
  },
  campaigns: {
    key: "campaigns",
    title: "Admin Support - Campaigns",
    searchLabel: "Search by summary, description, or creator",
    searchPlaceholder: "Type summary, description term, or creator name",
    connectionKey: "adminListCampaigns",
    query: ADMIN_LIST_CAMPAIGNS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "creatorName", label: "Creator", render: row => asString(row.creatorName) || "-" },
      { key: "summary", label: "Summary", render: row => asString(row.summary) || "-" },
      { key: "moderationStatus", label: "Status", render: row => asString(row.moderationStatus) || "-" },
      {
        key: "airdropTokenAmount",
        label: "Airdrop Topes",
        render: row => asString(row.airdropTokenAmount) || "0"
      },
      { key: "airdropDatetime", label: "Airdrop At", render: (row, locale) => renderDate(row.airdropDatetime, locale) },
      { key: "beginDatetime", label: "Begin", render: (row, locale) => renderDate(row.beginDatetime, locale) },
      { key: "endDatetime", label: "End", render: (row, locale) => renderDate(row.endDatetime, locale) },
      {
        key: "resourceRewardsMultiplier",
        label: "Rewards Multiplier",
        render: row => asString(row.resourceRewardsMultiplier) || "-"
      },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) }
    ],
    actions: (row) => <CampaignRowActions row={row} />
  },
  grants: {
    key: "grants",
    title: "Admin Support - Grants",
    searchLabel: "Search by title or description",
    searchPlaceholder: "Type title or description term",
    connectionKey: "adminListGrants",
    query: ADMIN_LIST_GRANTS_QUERY,
    columns: [
      { key: "id", label: "ID", render: row => asString(row.id) },
      { key: "title", label: "Title", render: row => asString(row.title) || "-" },
      { key: "description", label: "Description", render: row => asString(row.description) || "-" },
      { key: "amountGranted", label: "Amount", render: row => asString(row.amountGranted) || "0" },
      { key: "expirationDatetime", label: "Expires", render: (row, locale) => renderDate(row.expirationDatetime, locale) },
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) }
    ],
    pageActions: () => <GrantCreatePageAction />
  },
  reports: {
    key: "reports",
    title: "Admin Support - Reports",
    searchLabel: "Search by summary, description, account, or report ID",
    searchPlaceholder: "Type a report term, account name, or report ID",
    connectionKey: "adminListSupportReports",
    query: ADMIN_LIST_SUPPORT_REPORTS_QUERY,
    columns: [
      { key: "createdAt", label: "Created", render: (row, locale) => renderDate(row.createdAt, locale) },
      { key: "accountName", label: "Account", render: row => asString(row.accountName) || "-" },
      { key: "summary", label: "Summary", render: row => asString(row.summary) || "-" }
    ],
    actions: row => <SupportReportRowActions row={row} />
  },
  logs: {
    key: "logs",
    title: "Admin Support - Logs",
    searchLabel: "Search by component, message, or context",
    searchPlaceholder: "Type component name or log text",
    connectionKey: "adminListLogs",
    query: ADMIN_LIST_LOGS_QUERY,
    columns: [
      { key: "component", label: "Component", render: row => asString(row.component) || "-" },
      { key: "timestamp", label: "Timestamp", render: (row, locale) => renderDate(row.timestamp, locale) },
      { key: "severity", label: "Severity", render: row => asString(row.severity) || "-" },
      { key: "message", label: "Message", render: row => asString(row.message) || "-" },
      { key: "context", label: "Context", render: row => asString(row.context) || "-" }
    ],
    actions: (row) => <LogRowActions row={row} />
  }
};

export function isAdminSectionKey(value: string): value is AdminSectionKey {
  return ADMIN_SECTION_ORDER.some(key => key === value);
}

export function adminSectionHref(section: AdminSectionKey) {
  return `/admin/${section}`;
}

export function getAdminSectionConfig(section: AdminSectionKey) {
  return ADMIN_SECTIONS[section];
}

export function getAdminSectionOrder() {
  return ADMIN_SECTION_ORDER;
}

type AdminSupportPageProps = {
  section: AdminSectionKey;
};

export default function AdminSupportPage({ section }: AdminSupportPageProps) {
  const locale = i18n.language ?? "en";
  const router = useRouter();
  const [searchInput, setSearchInput] = useState("");
  const [searchValue, setSearchValue] = useState<string | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [offset, setOffset] = useState(0);
  const { isAdmin, isChecking, isRedirecting, isForbiddenRedirecting } = useRequireAdmin();
  const config = getAdminSectionConfig(section);

  useEffect(() => {
    if (!router.isReady || section !== "campaigns") {
      return;
    }

    const { prefilledSearch, prefilledStatus } = resolveCampaignModerationPrefill({
      search: router.query.search,
      status: router.query.status
    });

    if (prefilledSearch) {
      setSearchInput(prefilledSearch);
      setSearchValue(prefilledSearch);
      setOffset(0);
    }

    if (prefilledStatus) {
      setStatusFilter(prefilledStatus);
      setOffset(0);
    }
  }, [router.isReady, router.query.search, router.query.status, section]);

  const variables = useMemo<AdminListQueryVariables>(
    () => ({
      pSearch: searchValue,
      pStatus: section === "campaigns" && statusFilter !== "all" ? statusFilter : null,
      pLimit: PAGE_SIZE,
      pOffset: offset
    }),
    [offset, searchValue, section, statusFilter]
  );

  const { data, loading, error } = useQuery<AdminListQueryData, AdminListQueryVariables>(config.query, {
    skip: isChecking || isRedirecting || isForbiddenRedirecting || !isAdmin,
    ...(section === "reports" ? { fetchPolicy: "no-cache" as const } : {}),
    variables
  });

  const connection = data?.[config.connectionKey];
  const rows = connection?.nodes ?? [];
  // PostgreSQL bigint counts may be serialized as strings by PostGraphile.
  const rowCount = rows[0]?.totalCount;
  const parsedRowCount = typeof rowCount === "number" || typeof rowCount === "string"
    ? Number(rowCount)
    : NaN;
  const totalCount = section === "reports" || section === "needs" || section === "claims"
    ? (Number.isSafeInteger(parsedRowCount) && parsedRowCount >= 0 ? parsedRowCount : 0)
    : connection?.totalCount ?? 0;
  const hasPreviousPage = offset > 0;
  const hasNextPage = offset + PAGE_SIZE < totalCount;
  const errorMessage = getUserFacingGraphQLErrorMessage(error);

  if (isChecking || isRedirecting || isForbiddenRedirecting) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Alert severity="info">Checking administrator access...</Alert>
        </Box>
      </PageContainer>
    );
  }

  if (!isAdmin) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Alert severity="error">Administrator access is required.</Alert>
        </Box>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Box sx={{ py: 4 }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ mb: 2, flexWrap: "wrap", rowGap: 1 }}>
          {getAdminSectionOrder().map(sectionKey => {
            const sectionConfig = getAdminSectionConfig(sectionKey);
            const selected = sectionKey === section;

            return (
              <Button
                key={sectionKey}
                component={Link}
                href={adminSectionHref(sectionKey)}
                variant={selected ? "contained" : "outlined"}
              >
                {sectionConfig.title.replace("Admin Support - ", "")}
              </Button>
            );
          })}
        </Stack>

        <Stack alignItems="center" direction="row" justifyContent="space-between" sx={{ mb: 2 }}>
          <Typography component="h1" variant="h4">
            {config.title}
          </Typography>
          {config.pageActions ? config.pageActions() : null}
        </Stack>

        {section === "reports" ? <Typography variant="body2" sx={{ mb: 2 }}>Newest reports first</Typography> : null}

        <Paper sx={{ p: 2, mb: 2 }} variant="outlined">
          <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
            <TextField
              fullWidth
              label={config.searchLabel}
              placeholder={config.searchPlaceholder}
              value={searchInput}
              onChange={event => {
                setSearchInput(event.target.value);
              }}
            />
            {section === "campaigns" ? (
              <FormControl sx={{ minWidth: 180 }}>
                <InputLabel id="campaign-status-filter-label">Status</InputLabel>
                <Select
                  label="Status"
                  labelId="campaign-status-filter-label"
                  value={statusFilter}
                  onChange={event => {
                    setStatusFilter(event.target.value);
                    setOffset(0);
                  }}
                >
                  <MenuItem value="all">All statuses</MenuItem>
                  {CAMPAIGN_MODERATION_STATUSES.map(option => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            ) : null}
            <Stack direction="row" spacing={1}>
              <Button
                onClick={() => {
                  const normalized = searchInput.trim();
                  setSearchValue(normalized.length > 0 ? normalized : undefined);
                  setOffset(0);
                }}
                variant="contained"
              >
                Search
              </Button>
              <Button
                onClick={() => {
                  setSearchInput("");
                  setSearchValue(undefined);
                  setStatusFilter("all");
                  setOffset(0);
                }}
                variant="outlined"
              >
                Reset
              </Button>
            </Stack>
          </Stack>
        </Paper>

        {loading ? <Alert severity="info" sx={{ mb: 2 }}>Loading records...</Alert> : null}
        {errorMessage ? <Alert severity="error" sx={{ mb: 2 }}>{errorMessage}</Alert> : null}

        {!loading && !errorMessage && rows.length === 0 ? (
          <Alert severity="info" sx={{ mb: 2 }}>No records found.</Alert>
        ) : null}

        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                {config.columns.map(column => (
                  <TableCell key={column.key}>{column.label}</TableCell>
                ))}
                {config.actions ? <TableCell>Actions</TableCell> : null}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, index) => {
                const rowKey = asString(row.id) || `${section}-${index}`;

                return (
                  <TableRow key={rowKey} hover>
                    {config.columns.map(column => (
                      <TableCell key={column.key}>{column.render(row, locale)}</TableCell>
                    ))}
                    {config.actions ? <TableCell>{config.actions(row)}</TableCell> : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>

        <Stack
          alignItems="center"
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          spacing={2}
          sx={{ mt: 2 }}
        >
          <Typography variant="body2">
            Showing {rows.length} of {totalCount} records
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button
              disabled={!hasPreviousPage}
              onClick={() => {
                setOffset(current => Math.max(0, current - PAGE_SIZE));
                void router.prefetch(adminSectionHref(section));
              }}
              variant="outlined"
            >
              Previous
            </Button>
            <Button
              disabled={!hasNextPage}
              onClick={() => {
                setOffset(current => current + PAGE_SIZE);
                void router.prefetch(adminSectionHref(section));
              }}
              variant="outlined"
            >
              Next
            </Button>
          </Stack>
        </Stack>
      </Box>
    </PageContainer>
  );
}
