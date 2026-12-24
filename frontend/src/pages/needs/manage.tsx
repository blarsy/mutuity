import { useEffect, useMemo, useRef, useState } from "react";
import { reportWriteError } from "../../monitoring/writeErrors";
import NextLink from "next/link";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@apollo/client/react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography
} from "@mui/material";
import { useTranslation } from "react-i18next";

import { PageContainer } from "../../components/PageContainer";
import { useAuth } from "../../features/auth/AuthProvider";
import { useRequireAuth } from "../../features/auth/requireAuth";
import { MY_NEEDS_CONNECTION_QUERY, SOFT_DELETE_NEED_MUTATION } from "../../features/needs/needs.queries";
import { getDisplayIntensityLabel } from "../../features/shared/displayIntensity";
import { NeedCard } from "../../features/ui/NeedCard";
import { centeredResponsiveListingCardGridSx } from "../../features/ui/listingCardGrid";
import { getUserFacingGraphQLErrorMessage } from "../../services/graphql/errorMessages";
import { formatSiteDateTime } from "../../features/shared/publicDateTime";

type ManageNeedNode = {
  id: string;
  creatorAccountId: string;
  isActive: boolean;
  title: string;
  description: string | null;
  location: string;
  imageUrls: string[];
  intensity: string;
  proposedTopesAmount: number | null;
  objectRequired: boolean;
  competenceRequired: boolean;
  toolingRequired: boolean;
  multiplePeopleRequired: boolean;
  requiredPeopleCount: number | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  accountByCreatorAccountId: {
    id: string;
    displayName: string | null;
    externalSubject: string;
  } | null;
};

type MyNeedsData = {
  allNeeds: {
    nodes: ManageNeedNode[];
    pageInfo: {
      hasNextPage: boolean;
      endCursor: string | null;
    };
  } | null;
};

type MyNeedsVariables = {
  creatorAccountId: string;
  first: number;
  after?: string;
};

const PAGE_SIZE = 10;

function formatUpdatedAt(value: string, locale: string) {
  return formatSiteDateTime(value, locale);
}

function buildNeedTags(need: ManageNeedNode, t: (key: string, options?: Record<string, unknown>) => string) {
  const tags = [getDisplayIntensityLabel(need.intensity as Parameters<typeof getDisplayIntensityLabel>[0], t)];

  if (need.objectRequired) {
    tags.push(t("filters.objectRequired"));
  }

  if (need.toolingRequired) {
    tags.push(t("filters.toolingRequired"));
  }

  if (need.competenceRequired) {
    tags.push(t("filters.competenceRequired"));
  }

  if (need.multiplePeopleRequired) {
    tags.push(need.requiredPeopleCount ? t("needTags.multiplePeopleCount", { count: need.requiredPeopleCount }) : t("filters.multiplePeopleRequired"));
  }

  return tags;
}

export default function ManageNeedsPage() {
  const router = useRouter();
  const { session } = useAuth();
  const { t, i18n } = useTranslation("needs");
  const { isAuthenticated, isChecking, isRedirecting } = useRequireAuth();
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [needPendingDelete, setNeedPendingDelete] = useState<ManageNeedNode | null>(null);
  const [deleteActionError, setDeleteActionError] = useState<string | null>(null);

  const { data, loading, error, fetchMore, refetch } = useQuery<MyNeedsData, MyNeedsVariables>(MY_NEEDS_CONNECTION_QUERY, {
    skip: !isAuthenticated || !session.account?.id,
    variables: {
      creatorAccountId: session.account?.id ?? "",
      first: PAGE_SIZE
    }
  });
  const [softDeleteNeed, { loading: deleting, error: deleteError }] = useMutation(SOFT_DELETE_NEED_MUTATION);

  const hasNextPage = data?.allNeeds?.pageInfo.hasNextPage ?? false;
  const endCursor = data?.allNeeds?.pageInfo.endCursor ?? null;

  useEffect(() => {
    if (!loadMoreRef.current || !isAuthenticated) {
      return;
    }

    const observer = new IntersectionObserver(entries => {
      const [entry] = entries;

      if (!entry?.isIntersecting || loading || !hasNextPage || !endCursor || !session.account?.id) {
        return;
      }

      void fetchMore({
        variables: {
          creatorAccountId: session.account.id,
          first: PAGE_SIZE,
          after: endCursor
        },
        updateQuery: (previousResult, { fetchMoreResult }) => {
          if (!fetchMoreResult?.allNeeds || !previousResult.allNeeds) {
            return previousResult;
          }

          return {
            allNeeds: {
              ...fetchMoreResult.allNeeds,
              nodes: [...previousResult.allNeeds.nodes, ...fetchMoreResult.allNeeds.nodes]
            }
          };
        }
      });
    });

    observer.observe(loadMoreRef.current);

    return () => {
      observer.disconnect();
    };
  }, [endCursor, fetchMore, hasNextPage, isAuthenticated, loading, session.account?.id]);

  const sortedNeeds = useMemo(() => {
    return [...(data?.allNeeds?.nodes ?? [])].sort(
      (left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
    );
  }, [data?.allNeeds?.nodes]);
  
  const errorMessage = deleteActionError ?? getUserFacingGraphQLErrorMessage(error) ?? getUserFacingGraphQLErrorMessage(deleteError);

  const confirmSoftDelete = async () => {
    if (!needPendingDelete) {
      return;
    }

    setDeleteActionError(null);
    try {
      await softDeleteNeed({ variables: { id: needPendingDelete.id } });
    } catch (error) {
      reportWriteError("listing-delete-failed", error);
      setDeleteActionError(getUserFacingGraphQLErrorMessage(error instanceof Error ? error : { message: "" }));
      return;
    }
    setNeedPendingDelete(null);
    try {
      await refetch({ first: Math.max(PAGE_SIZE, data?.allNeeds?.nodes.length ?? 0), after: undefined });
    } catch (error) {
      reportWriteError("listing-delete-failed", error);
      setDeleteActionError(getUserFacingGraphQLErrorMessage(error instanceof Error ? error : { message: "" }));
    }
  };

  if (!isAuthenticated) {
    return (
      <PageContainer>
        <Box sx={{ py: 6 }}>
          <Typography component="h1" gutterBottom variant="h4">
            {t("manage.title")}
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
          <Box sx={{ alignItems: "center", display: "flex", flexWrap: "wrap", gap: 2, justifyContent: "space-between" }}>
            <Typography component="h1" variant="h4">
              {t("manage.title")}
            </Typography>
            <Button component={NextLink} href="/app/needs/create" variant="contained">
              {t("manage.addButton")}
            </Button>
          </Box>

          {loading ? <Alert severity="info">{t("manage.loading")}</Alert> : null}
          {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

          {!loading && !errorMessage && sortedNeeds.length === 0 ? (
            <Alert severity="info">{t("manage.empty")}</Alert>
          ) : null}

          <Box sx={centeredResponsiveListingCardGridSx}>
            {sortedNeeds.map(need => {
              const creatorLabel = need.accountByCreatorAccountId?.displayName
                ?? need.accountByCreatorAccountId?.externalSubject
                ?? need.creatorAccountId;

              return (
                <NeedCard
                  cardMaxWidth={400}
                  actions={need.isActive ? (
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                      <Button
                        component={NextLink}
                        href={`/needs/create?needId=${need.id}`}
                        size="small"
                        variant="outlined"
                      >
                        {t("actions.edit", { ns: "common" })}
                      </Button>
                      <Button
                        color="error"
                        disabled={deleting}
                        onClick={() => { setDeleteActionError(null); setNeedPendingDelete(need); }}
                        size="small"
                        variant="text"
                      >
                        {t("actions.delete", { ns: "common" })}
                      </Button>
                    </Stack>
                  ) : undefined}
                  chips={
                    <>
                      {!need.isActive ? <Chip label={t("detail.availability.VISIBLE_DELETED")} size="small" /> : null}
                      {buildNeedTags(need, t).slice(0, 2).map(tag => (
                        <Chip key={`${need.id}-${tag}`} label={tag} size="small" variant="outlined" />
                      ))}
                    </>
                  }
                  creatorName={creatorLabel}
                  description={need.description}
                  expiresAt={need.expiresAt}
                  tokenAmount={need.proposedTopesAmount}
                  footer={(
                    <Typography color="text.secondary" variant="body2">
                      {t("lastUpdated", { ns: "common", date: formatUpdatedAt(need.updatedAt, i18n?.language ?? "en") })}
                    </Typography>
                  )}
                  key={need.id}
                  imageUrls={need.imageUrls}
                  onClick={() => {
                    void router.push(`/needs/${need.id}`);
                  }}
                  onCreatorClick={() => {
                    void router.push(`/accounts/${need.creatorAccountId}`);
                  }}
                  title={need.title}
                />
              );
            })}
          </Box>

          {hasNextPage ? (
            <Box ref={loadMoreRef} sx={{ display: "flex", gridColumn: "1 / -1", justifyContent: "center", mt: 2 }}>
              <Chip label={t("manage.loadingMore")} size="small" variant="outlined" />
            </Box>
          ) : null}
        </Stack>
      </Box>

      <Dialog onClose={() => setNeedPendingDelete(null)} open={Boolean(needPendingDelete)}>
        <DialogTitle>{t("manage.deleteDialog.title")}</DialogTitle>
        <DialogContent>
          {deleteActionError ? <Alert severity="error">{deleteActionError}</Alert> : null}
          <Typography variant="body2">
            {t("manage.deleteDialog.body", { title: needPendingDelete?.title ?? "" })}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={deleting} onClick={() => setNeedPendingDelete(null)}>
            {t("actions.cancel", { ns: "common" })}
          </Button>
          <Button color="error" disabled={deleting} onClick={() => void confirmSoftDelete()} variant="contained">
            {deleting ? t("manage.deleteDialog.deleting") : t("actions.delete", { ns: "common" })}
          </Button>
        </DialogActions>
      </Dialog>

    </PageContainer>
  );
}
