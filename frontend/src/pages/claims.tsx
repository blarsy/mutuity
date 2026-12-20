import { useEffect, useMemo, useState } from "react";
import { reportWriteError } from "../monitoring/writeErrors";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@apollo/client/react";
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";

import { PageContainer } from "../components/PageContainer";
import { useAuth } from "../features/auth/AuthProvider";
import { WorkspaceChatButton } from "../features/chat/WorkspaceChatButton";
import { useRequireAuth } from "../features/auth/requireAuth";
import {
  CANCEL_NEED_CLAIM_MUTATION,
  DECLINE_NEED_CLAIM_MUTATION,
  SETTLE_NEED_CLAIM_MUTATION
} from "../features/needs/needClaims.queries";
import { NeedClaimManagementPage } from "../features/needs/NeedClaimManagementPage";
import { NeedClaimStatusChip } from "../features/needs/NeedClaimStatusChip";
import { NeedCard } from "../features/ui/NeedCard";
import {
  ViewerClaimOverviewDocument,
  type ViewerClaimOverviewQuery,
  type ViewerClaimOverviewQueryVariables
} from "../graphql/generated";
import { useAccountEventSignal } from "../services/graphql/accountEvents";
import { handleRealtimeRefresh } from "../services/graphql/realtime";
import { getUserFacingGraphQLErrorMessage } from "../services/graphql/errorMessages";
import { formatSiteDateTime } from "../features/shared/publicDateTime";

type ClaimOverviewNode = NonNullable<ViewerClaimOverviewQuery["sentNeedClaims"]>["nodes"][number];
type ClaimOverviewNodeWithNeed = ClaimOverviewNode & {
  needByNeedId: NonNullable<ClaimOverviewNode["needByNeedId"]>;
};
type ClaimNotificationLike = {
  id?: string;
  needClaimId: string;
  eventType: string;
  payload: {
    reason?: string;
  } | null;
  createdAt: string;
  readAt?: string | null;
};

type AutoClosureReason = "need_deactivated" | "need_expired";

function hasNeedByNeedId(claim: ClaimOverviewNode): claim is ClaimOverviewNodeWithNeed {
  return claim.needByNeedId != null;
}

function isCreatedByCurrentAccount(claim: ClaimOverviewNode, currentAccountId: string | null): claim is ClaimOverviewNodeWithNeed {
  return hasNeedByNeedId(claim) && claim.needByNeedId.creatorAccountId === currentAccountId;
}

export function buildAutoClosureReasonByClaimId(notifications: ClaimNotificationLike[]): Map<string, AutoClosureReason> {
  const latestByClaimId = new Map<string, { createdAt: string; reason: AutoClosureReason }>();

  for (const notification of notifications) {
    let reason: AutoClosureReason | null = null;
    if (notification.eventType === "claim_need_deactivated") {
      reason = "need_deactivated";
    } else if (notification.eventType === "claim_expired") {
      reason = "need_expired";
    } else if (
      notification.eventType === "claim_declined"
      && (notification.payload?.reason === "need_deactivated" || notification.payload?.reason === "need_expired")
    ) {
      reason = notification.payload.reason;
    }

    if (!reason) {
      continue;
    }

    const previous = latestByClaimId.get(notification.needClaimId);
    if (!previous || new Date(notification.createdAt).getTime() >= new Date(previous.createdAt).getTime()) {
      latestByClaimId.set(notification.needClaimId, { createdAt: notification.createdAt, reason });
    }
  }

  const mapped = new Map<string, AutoClosureReason>();
  for (const [claimId, value] of latestByClaimId.entries()) {
    mapped.set(claimId, value.reason);
  }

  return mapped;
}

function formatDate(value: string | null, noDateLabel: string, locale: string) {
  if (!value) {
    return noDateLabel;
  }

  return formatSiteDateTime(value, locale);
}

function InactiveExplanation({
  claim,
  t,
  locale,
  autoClosureReason
}: {
  claim: ClaimOverviewNode;
  t: (k: string, opts?: Record<string, unknown>) => string;
  locale: string;
  autoClosureReason?: AutoClosureReason;
}) {
  const { status } = claim;
  const key = status.toLowerCase() as "settled" | "declined" | "withdrawn" | "expired";
  const decisionDate = claim.settledAt ?? claim.updatedAt;
  const severity = status === "SETTLED" ? "success" : status === "DECLINED" ? "error" : "warning";

  if (key === "declined" && autoClosureReason === "need_deactivated") {
    return (
      <Alert severity={severity} sx={{ py: 0.5 }}>
        {t("inactive.declinedNeedDeactivated", { date: formatDate(decisionDate, "", locale) })}
      </Alert>
    );
  }

  if (key === "declined" && autoClosureReason === "need_expired") {
    return (
      <Alert severity={severity} sx={{ py: 0.5 }}>
        {t("inactive.declinedNeedExpired", { date: formatDate(decisionDate, "", locale) })}
      </Alert>
    );
  }

  const opts = key === "expired" ? {} : { date: formatDate(decisionDate, "", locale) };
  return <Alert severity={severity} sx={{ py: 0.5 }}>{t(`inactive.${key}`, opts)}</Alert>;
}

export default function ClaimsPage() {
  const router = useRouter();
  const { session } = useAuth();
  const { t, i18n } = useTranslation("claims");
  const locale = i18n?.language ?? "en";
  const { isAuthenticated, isChecking, isRedirecting } = useRequireAuth();
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const [settleConfirmClaimId, setSettleConfirmClaimId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sentFilter, setSentFilter] = useState<"active" | "inactive" | "all">("active");
  const [receivedFilter, setReceivedFilter] = useState<"active" | "inactive" | "all">("active");
  const [sentPageSize, setSentPageSize] = useState(5);
  const [receivedPageSize, setReceivedPageSize] = useState(5);

  const selectClaim = (claimId: string) => {
    setSelectedClaimId(claimId);
    if (typeof window === "undefined") {
      return;
    }

    window.setTimeout(() => {
      const panel = document.getElementById("claim-management-panel");
      panel?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const { data, loading, error, refetch } = useQuery<ViewerClaimOverviewQuery, ViewerClaimOverviewQueryVariables>(ViewerClaimOverviewDocument, {
    fetchPolicy: "cache-and-network",
    nextFetchPolicy: "cache-first",
    skip: !isAuthenticated,
    variables: { viewerId: session.account?.id ?? "" }
  });

  const [cancelClaim, { loading: cancelling }] = useMutation(CANCEL_NEED_CLAIM_MUTATION, {
    onCompleted: () => { handleRealtimeRefresh(() => refetch()); }
  });
  const [declineClaim, { loading: declining }] = useMutation(DECLINE_NEED_CLAIM_MUTATION, {
    onCompleted: () => { handleRealtimeRefresh(() => refetch()); }
  });
  const [settleClaim, { loading: settling }] = useMutation(SETTLE_NEED_CLAIM_MUTATION, {
    onCompleted: () => {
      setSettleConfirmClaimId(null);
      handleRealtimeRefresh(() => refetch());
    }
  });

  const runClaimAction = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (error) {
      reportWriteError("claim-action-failed", error);
      setActionError(getUserFacingGraphQLErrorMessage(error instanceof Error ? error : { message: "" }));
    }
  };

  const handleSettleConfirm = () => {
    if (!settleConfirmClaimId) return;
    void runClaimAction(() => settleClaim({ variables: { input: { needClaimId: settleConfirmClaimId } } }));
  };

  useAccountEventSignal(() => refetch(), isAuthenticated);

  const currentAccountId = session.account?.id ?? null;
  const viewerBalance = data?.currentTokenBalance ?? null;
  const allClaims = useMemo(() => {
    const sent = data?.sentNeedClaims?.nodes ?? [];
    const received = data?.receivedNeedClaims?.nodes ?? [];
    // The unfiltered received connection can also contain sent claims under RLS.
    const uniqueClaims = new Map([...sent, ...received].map(claim => [claim.id, claim]));
    return [...uniqueClaims.values()].sort(
      (left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
    );
  }, [data?.sentNeedClaims?.nodes, data?.receivedNeedClaims?.nodes]);

  useEffect(() => {
    if (!router.isReady) {
      return;
    }

    const claimId = typeof router.query.claimId === "string" ? router.query.claimId : null;
    if (!claimId) {
      return;
    }

    if (allClaims.some(claim => claim.id === claimId)) {
      selectClaim(claimId);
    }
  }, [allClaims, router.isReady, router.query.claimId]);

  const applyFilter = (claims: ClaimOverviewNodeWithNeed[], filter: "active" | "inactive" | "all") => {
    if (filter === "active") return claims.filter(c => c.status === "OPEN");
    if (filter === "inactive") return claims.filter(c => c.status !== "OPEN");
    return claims;
  };

  const sentAll = allClaims.filter(
    (claim): claim is ClaimOverviewNodeWithNeed => claim.claimerAccountId === currentAccountId && hasNeedByNeedId(claim)
  );
  const receivedAll = allClaims.filter(
    (claim): claim is ClaimOverviewNodeWithNeed => isCreatedByCurrentAccount(claim, currentAccountId)
  );
  const autoClosureReasonByClaimId = useMemo(
    () => buildAutoClosureReasonByClaimId(data?.allNeedClaimNotifications?.nodes ?? []),
    [data?.allNeedClaimNotifications?.nodes]
  );
  const sentFiltered = applyFilter(sentAll, sentFilter);
  const receivedFiltered = applyFilter(receivedAll, receivedFilter);
  const sentClaims = sentFiltered.slice(0, sentPageSize);
  const receivedClaims = receivedFiltered.slice(0, receivedPageSize);
  const errorMessage = getUserFacingGraphQLErrorMessage(error);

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
              {t("workspaceTitle")}
            </Typography>
          </Box>

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
            <Chip color="primary" label={t("sentCount", { count: sentAll.length })} />
            <Chip color="secondary" label={t("receivedCount", { count: receivedAll.length })} />
          </Stack>

          {loading && !data ? <Alert severity="info">{t("loading")}</Alert> : null}
          {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
          {actionError && !settleConfirmClaimId ? <Alert severity="error">{actionError}</Alert> : null}

          {selectedClaimId ? (
            <Box id="claim-management-panel" sx={{ scrollMarginTop: 24 }}>
              <NeedClaimManagementPage
                claimId={selectedClaimId}
                currentAccountId={currentAccountId ?? ""}
                onClaimsChanged={() => {
                  void refetch();
                }}
              />
            </Box>
          ) : null}

          <Box sx={{ display: "grid", gap: 4, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
          <Stack spacing={2} sx={{ minWidth: 0 }}>
            <Stack alignItems="center" direction={{ xs: "column", sm: "row" }} flexWrap="wrap" gap={1} justifyContent="space-between">
              <Typography variant="h5">{t("sentSection")}</Typography>
              <ToggleButtonGroup
                exclusive
                onChange={(_, val: "active" | "inactive" | "all" | null) => {
                  if (val) {
                    setSentFilter(val);
                    setSentPageSize(5);
                  }
                }}
                size="small"
                value={sentFilter}
              >
                <ToggleButton value="active">{t("filter.active")}</ToggleButton>
                <ToggleButton value="inactive">{t("filter.inactive")}</ToggleButton>
                <ToggleButton value="all">{t("filter.all")}</ToggleButton>
              </ToggleButtonGroup>
            </Stack>
            {sentAll.length === 0 ? (
              <Alert severity="info">{t("sentEmpty")}</Alert>
            ) : sentFiltered.length === 0 ? (
              <Alert severity="info">{t("sentFilterEmpty")}</Alert>
            ) : (
              <>
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
                  {sentClaims.map(claim => {
                    const need = claim.needByNeedId;
                    const imageUrls = (need.imageUrls ?? []).filter((url: string | null): url is string => typeof url === "string" && url.length > 0);
                    const claimConversationId = claim.claimConversationsByNeedClaimId.nodes[0]?.id ?? null;
                    const isOpen = claim.status === "OPEN";

                  return (
                    <NeedCard
                      actions={
                        <Stack direction={{ xs: "column", sm: "row" }} flexWrap="wrap" gap={1}>
                          {isOpen ? (
                            <Button
                              color="error"
                              disabled={cancelling}
                              onClick={() => {
                                void runClaimAction(() => cancelClaim({ variables: { input: { needClaimId: claim.id } } }));
                              }}
                              variant="outlined"
                            >
                              {t("actions.cancel")}
                            </Button>
                          ) : null}
                          <Button
                            onClick={() => {
                              selectClaim(claim.id);
                            }}
                            variant="contained"
                          >
                            {t("actions.viewClaim")}
                          </Button>
                          <WorkspaceChatButton
                            kind="need"
                            contextId={need.id}
                            creatorAccountId={need.creatorAccountId}
                            participantAccountId={claim.claimerAccountId}
                            linkedConversationId={claimConversationId}
                            needClaimId={claim.id}
                            title={need.title}
                            label={t("actions.chat")}
                          />
                        </Stack>
                      }
                      chips={
                        <>
                          <NeedClaimStatusChip settledAt={claim.settledAt} showSummary={false} status={claim.status} />
                        </>
                      }
                      creatorName={need.creatorAccountId === currentAccountId
                        ? t("you")
                        : need.accountByCreatorAccountId?.displayName?.trim()
                          || need.accountByCreatorAccountId?.externalSubject
                          || t("needOwner")}
                      description={
                        claim.message?.trim()
                          ? t("yourNote", { message: claim.message })
                          : isOpen ? t("openClaimHint") : null
                      }
                      imageUrls={imageUrls}
                      showImageGallery={false}
                      tokenAmount={need.proposedTopesAmount}
                      footer={
                        <Stack spacing={0.5}>
                          {!isOpen ? (
                            <InactiveExplanation
                              autoClosureReason={autoClosureReasonByClaimId.get(claim.id)}
                              claim={claim}
                              locale={locale}
                              t={t}
                            />
                          ) : null}
                          <Typography color="text.secondary" variant="body2">
                            {t("sent")}: {formatDate(claim.createdAt, t("noDateYet"), locale)}
                            {claim.updatedAt !== claim.createdAt ? ` • ${t("updated")}: ${formatDate(claim.updatedAt, t("noDateYet"), locale)}` : ""}
                          </Typography>
                        </Stack>
                      }
                      key={claim.id}
                      onClick={() => {
                        selectClaim(claim.id);
                      }}
                      onListingClick={() => void router.push(`/needs/${need.id}`)}
                      onCreatorClick={() => {
                        void router.push(`/accounts/${need.creatorAccountId}`);
                      }}
                      title={need.title}
                    />
                  );
                })}
              </Box>
              {sentFiltered.length > sentPageSize ? (
                <Button onClick={() => { setSentPageSize(n => n + 5); }} variant="text">
                  {t("loadMore")}
                </Button>
              ) : null}
            </>
            )}
          </Stack>

          <Stack spacing={2} sx={{ minWidth: 0 }}>
            <Stack alignItems="center" direction={{ xs: "column", sm: "row" }} flexWrap="wrap" gap={1} justifyContent="space-between">
              <Typography variant="h5">{t("receivedSection")}</Typography>
              <ToggleButtonGroup
                exclusive
                onChange={(_, val: "active" | "inactive" | "all" | null) => {
                  if (val) {
                    setReceivedFilter(val);
                    setReceivedPageSize(5);
                  }
                }}
                size="small"
                value={receivedFilter}
              >
                <ToggleButton value="active">{t("filter.active")}</ToggleButton>
                <ToggleButton value="inactive">{t("filter.inactive")}</ToggleButton>
                <ToggleButton value="all">{t("filter.all")}</ToggleButton>
              </ToggleButtonGroup>
            </Stack>
            {receivedAll.length === 0 ? (
              <Alert severity="info">{t("receivedEmpty")}</Alert>
            ) : receivedFiltered.length === 0 ? (
              <Alert severity="info">{t("receivedFilterEmpty")}</Alert>
            ) : (
              <>
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "minmax(0, 1fr)" }}>
                  {receivedClaims.map(claim => {
                    const need = claim.needByNeedId;
                    const imageUrls = (need.imageUrls ?? []).filter((url: string | null): url is string => typeof url === "string" && url.length > 0);
                    const claimerLabel = [
                      claim.accountByClaimerAccountId?.displayName,
                      claim.accountByClaimerAccountId?.externalSubject
                    ].find(value => typeof value === "string" && value.trim().length > 0)?.trim()
                      ?? t("detail.unknownAccount");
                    const claimConversationId = claim.claimConversationsByNeedClaimId.nodes[0]?.id ?? null;
                    const isOpen = claim.status === "OPEN";
                    const requiredTopes = claim.needByNeedId.proposedTopesAmount ?? 0;
                    const canSettle = viewerBalance === null || viewerBalance >= requiredTopes;

                    return (
                    <NeedCard
                      actions={
                        <Stack direction={{ xs: "column", sm: "row" }} flexWrap="wrap" gap={1}>
                          {isOpen ? (
                            <Button
                              color="success"
                              disabled={settling || !canSettle}
                              onClick={() => {
                                setActionError(null);
                                setSettleConfirmClaimId(claim.id);
                              }}
                              title={!canSettle ? t("settleDisabledHint", { amount: requiredTopes }) : undefined}
                              variant="contained"
                            >
                              {t("actions.settle")}
                            </Button>
                          ) : null}
                          {isOpen && !canSettle ? (
                            <Typography color="error" variant="caption">
                              {t("settleDisabledHint", { amount: requiredTopes })}
                            </Typography>
                          ) : null}
                          {isOpen ? (
                            <Button
                              color="error"
                              disabled={declining}
                              onClick={() => {
                                void runClaimAction(() => declineClaim({ variables: { input: { needClaimId: claim.id } } }));
                              }}
                              variant="outlined"
                            >
                              {t("actions.decline")}
                            </Button>
                          ) : null}
                          <Button
                            onClick={() => {
                              selectClaim(claim.id);
                            }}
                            variant={isOpen ? "outlined" : "contained"}
                          >
                            {t("actions.reviewClaim")}
                          </Button>
                          <WorkspaceChatButton
                            kind="need"
                            contextId={need.id}
                            creatorAccountId={need.creatorAccountId}
                            participantAccountId={claim.claimerAccountId}
                            linkedConversationId={claimConversationId}
                            needClaimId={claim.id}
                            title={need.title}
                            label={t("actions.chat")}
                          />
                        </Stack>
                      }
                      chips={
                        <>
                          <NeedClaimStatusChip settledAt={claim.settledAt} showSummary={false} status={claim.status} />
                          <Chip label={claimerLabel} size="small" variant="outlined" />
                        </>
                      }
                      creatorName={claimerLabel}
                      description={
                        claim.message?.trim()
                          ? t("helperNote", { message: claim.message })
                          : isOpen ? t("reviewClaimHint") : null
                      }
                      imageUrls={imageUrls}
                      showImageGallery={false}
                      tokenAmount={need.proposedTopesAmount}
                      footer={
                        <Stack spacing={0.5}>
                            {!isOpen ? (
                              <InactiveExplanation
                                autoClosureReason={autoClosureReasonByClaimId.get(claim.id)}
                                claim={claim}
                                locale={locale}
                                t={t}
                              />
                            ) : null}
                          <Typography color="text.secondary" variant="body2">
                            {t("received")}: {formatDate(claim.createdAt, t("noDateYet"), locale)}
                            {claim.updatedAt !== claim.createdAt ? ` • ${t("updated")}: ${formatDate(claim.updatedAt, t("noDateYet"), locale)}` : ""}
                          </Typography>
                        </Stack>
                      }
                      key={claim.id}
                      onClick={() => {
                        selectClaim(claim.id);
                      }}
                      onListingClick={() => void router.push(`/needs/${need.id}`)}
                      onCreatorClick={() => {
                        void router.push(`/accounts/${claim.claimerAccountId}`);
                      }}
                      title={need.title}
                    />
                  );
                })}
              </Box>
              {receivedFiltered.length > receivedPageSize ? (
                <Button onClick={() => { setReceivedPageSize(n => n + 5); }} variant="text">
                  {t("loadMore")}
                </Button>
              ) : null}
            </>
            )}
          </Stack>
          </Box>
        </Stack>
      </Box>

      <Dialog maxWidth="xs" open={settleConfirmClaimId !== null} onClose={() => { setSettleConfirmClaimId(null); setActionError(null); }}>
        <DialogTitle>{t("settleConfirm.title")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("settleConfirm.message")}</DialogContentText>
          {actionError ? <Alert severity="error">{actionError}</Alert> : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setSettleConfirmClaimId(null); setActionError(null); }}>{t("settleConfirm.cancel")}</Button>
          <Button color="success" disabled={settling} onClick={handleSettleConfirm} variant="contained">{t("settleConfirm.confirm")}</Button>
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
}
