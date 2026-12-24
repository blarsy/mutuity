import Head from "next/head";
import type { GetServerSideProps } from "next";
import NextLink from "next/link";
import { useRouter } from "next/router";
import { useMutation, useQuery } from "@apollo/client/react";
import { gql } from "@apollo/client";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  Typography
} from "@mui/material";
import LinkIcon from '@mui/icons-material/Link';
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { alpha } from "@mui/material/styles";

import { RichTextContent } from "../../../components/richText/RichTextContent";
import { PageContainer } from "../../../components/PageContainer";
import { TokenAmount } from "../../../components/TokenAmount";
import { useAuth } from "../../../features/auth/AuthProvider";
import { buildCampaignExplainerSlides } from "../../../features/campaigns/campaignExplainer";
import { CampaignExplainerDialog } from "../../../features/campaigns/CampaignExplainerDialog";
import { resolveCampaignParticipationState } from "../../../features/campaigns/campaignParticipation";
import {
  buildCampaignPageMeta,
  plainText,
  resolveCampaignAvailabilityState
} from "../../../features/shared/publicPageSeo";
import { formatSiteDateTime } from "../../../features/shared/publicDateTime";
import { resolveMobileStoreLinks } from "../../../features/shared/mobileStoreLinks";
import { fetchServerGraphql, getLanguageFromHeaders } from "../../../features/shared/serverGraphql";
import { NeedCard } from "../../../features/ui/NeedCard";
import { ResourceCard } from "../../../features/ui/ResourceCard";
import { centeredResponsiveListingCardGridSx } from "../../../features/ui/listingCardGrid";
import { getUserFacingGraphQLErrorMessage } from "../../../services/graphql/errorMessages";
import { campaignJoinStatus, campaignSelectionLocked, effectiveCampaignRelation, useCampaignLifecycleNow, type CampaignListingRelation } from "../../../features/campaigns/campaignListingLifecycle";
import { CampaignListingFeedback } from "../../../features/campaigns/CampaignListingFeedback";
import { PublicCampaignJoinedListings } from "../../../features/campaigns/PublicCampaignJoinedListings";

type PublicCampaignDetailData = {
  campaignById: {
    id: string;
    creatorAccountId: string;
    title: string;
    description: string;
    theme: string;
    moderationStatus: string;
    imageUrl: string | null;
    startAt: string;
    airdropAt: string;
    endAt: string;
    airdropAmount: number;
    rewardsMultiplier: number;
    accountByCreatorAccountId: {
      id: string;
      displayName: string | null;
      externalSubject: string;
    } | null;
  } | null;
};

type PublicCampaignDetailPageProps = {
  campaignId: string;
  initialCampaign: PublicCampaignDetailData["campaignById"];
};

type CampaignJoinStatus = CampaignListingRelation["status"];

type MyActiveResourcesForCampaignData = {
  allResources: {
    nodes: {
      id: string;
      creatorAccountId: string;
      title: string;
      description: string | null;
      location: string | null;
      defaultTokenAmount: number | null;
      imageUrls: string[] | null;
      categoryLabels: string[];
      isProduct: boolean;
      isService: boolean;
      canBeGiven: boolean;
      canBeExchanged: boolean;
      canBeTakenAway: boolean;
      canBeDelivered: boolean;
      expiresAt: string | null;
      updatedAt: string;
      accountByCreatorAccountId: {
        id: string;
        displayName: string | null;
        externalSubject: string;
      } | null;
      campaignResourcesByResourceId: {
        nodes: CampaignListingRelation[];
      };
    }[];
  };
};

type MyActiveResourcesForCampaignVariables = {
  creatorAccountId: string;
  campaignId: string;
};

type MyActiveNeedsForCampaignData = {
  allNeeds: {
    nodes: {
      id: string;
      creatorAccountId: string;
      title: string;
      description: string | null;
      intensity: string;
      proposedTopesAmount: number | null;
      imageUrls: string[] | null;
      expiresAt: string | null;
      accountByCreatorAccountId: {
        id: string;
        displayName: string | null;
        externalSubject: string;
      } | null;
      campaignNeedsByNeedId: {
        nodes: CampaignListingRelation[];
      };
    }[];
  };
};

type MyActiveNeedsForCampaignVariables = {
  creatorAccountId: string;
  campaignId: string;
};

const MY_ACTIVE_RESOURCES_FOR_CAMPAIGN_QUERY = gql`
  query MyActiveResourcesForCampaign($creatorAccountId: UUID!) {
    allResources: activeProfileResources(
      pAccountId: $creatorAccountId
    ) {
      nodes {
        id
        creatorAccountId
        title
        description
        location
        defaultTokenAmount
        imageUrls
        categoryLabels
        isProduct
        isService
        canBeGiven
        canBeExchanged
        canBeTakenAway
        canBeDelivered
        expiresAt
        updatedAt
        accountByCreatorAccountId {
          id
          displayName
          externalSubject
        }
        campaignResourcesByResourceId(orderBy: SUBMITTED_AT_DESC) {
          nodes {
            campaignId
            submissionId
            submittedAt
            actedAt
            rejectionNote
            isCurrent
            status
            campaignByCampaignId { title startAt endAt }
          }
        }
      }
    }
  }
`;

const REQUEST_RESOURCE_JOIN_MUTATION = gql`
  mutation RequestResourceJoinToCampaign($campaignId: UUID!, $resourceId: UUID!) {
    linkCampaignResource(input: { pCampaignId: $campaignId, pResourceId: $resourceId }) {
      campaignResource {
        campaignId
        resourceId
        status
      }
    }
  }
`;

const MY_ACTIVE_NEEDS_FOR_CAMPAIGN_QUERY = gql`
  query MyActiveNeedsForCampaign($creatorAccountId: UUID!) {
    allNeeds: activeProfileNeeds(pAccountId: $creatorAccountId) {
      nodes {
        id
        creatorAccountId
        title
        description
        intensity
        proposedTopesAmount
        imageUrls
        expiresAt
        accountByCreatorAccountId {
          id
          displayName
          externalSubject
        }
        campaignNeedsByNeedId(orderBy: SUBMITTED_AT_DESC) {
          nodes {
            campaignId
            submissionId
            submittedAt
            actedAt
            rejectionNote
            isCurrent
            status
            campaignByCampaignId { title startAt endAt }
          }
        }
      }
    }
  }
`;

const REQUEST_NEED_JOIN_MUTATION = gql`
  mutation RequestNeedJoinToCampaign($campaignId: UUID!, $needId: UUID!) {
    linkCampaignNeed(input: { pCampaignId: $campaignId, pNeedId: $needId }) {
      campaignNeed {
        campaignId
        needId
        status
      }
    }
  }
`;

const REOPEN_NEED_JOIN_REQUEST_MUTATION = gql`
  mutation ReopenNeedJoinToCampaign($campaignId: UUID!, $needId: UUID!) {
    linkCampaignNeed(input: { pCampaignId: $campaignId, pNeedId: $needId }) {
      campaignNeed {
        campaignId
        needId
        status
      }
    }
  }
`;

const REOPEN_RESOURCE_JOIN_REQUEST_MUTATION = gql`
  mutation ReopenResourceJoinToCampaign($campaignId: UUID!, $resourceId: UUID!) {
    linkCampaignResource(input: { pCampaignId: $campaignId, pResourceId: $resourceId }) {
      campaignResource {
        campaignId
        resourceId
        status
      }
    }
  }
`;

const PUBLIC_CAMPAIGN_DETAIL_SSR_QUERY = `
  query PublicCampaignDetailSSR($campaignId: UUID!) {
    campaignById(id: $campaignId) {
      id
      creatorAccountId
      title
      description
      theme
      moderationStatus
      imageUrl
      startAt
      airdropAt
      endAt
      airdropAmount
      rewardsMultiplier
      accountByCreatorAccountId {
        id
        displayName
        externalSubject
      }
    }
  }
`;

export default function PublicCampaignDetailPage({
  campaignId,
  initialCampaign
}: PublicCampaignDetailPageProps) {
  const { session } = useAuth();
  const { t, i18n } = useTranslation("campaigns");
  const router = useRouter();
  const lifecycleNow = useCampaignLifecycleNow();
  const campaign = initialCampaign;
  const locale = i18n?.language ?? "fr";
  const formattedDates = {
    startAt: campaign ? formatSiteDateTime(campaign.startAt, locale) : "",
    airdropAt: campaign ? formatSiteDateTime(campaign.airdropAt, locale) : "",
    endAt: campaign ? formatSiteDateTime(campaign.endAt, locale) : ""
  };
  const availabilityState = resolveCampaignAvailabilityState(campaign);
  const [now, setNow] = useState(() => Date.now());
  const participationState = resolveCampaignParticipationState(campaign, now);
  const canJoinCampaign = participationState === "running";

  useEffect(() => {
    const nextBoundary = [Date.parse(campaign?.startAt ?? ""), Date.parse(campaign?.airdropAt ?? ""), Date.parse(campaign?.endAt ?? "")]
      .filter(timestamp => Number.isFinite(timestamp) && timestamp > now)
      .sort((a, b) => a - b)[0];
    if (nextBoundary === undefined) return;

    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(0, nextBoundary - Date.now()), 2_147_483_647));
    return () => clearTimeout(timer);
  }, [campaign?.startAt, campaign?.airdropAt, campaign?.endAt, now]);

  const [selectedResourceIds, setSelectedResourceIds] = useState<string[]>([]);
  const [runningResourceIds, setRunningResourceIds] = useState<string[]>([]);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [joinActionError, setJoinActionError] = useState<string | null>(null);
  const [joinActionSuccessCount, setJoinActionSuccessCount] = useState(0);
  const [selectedNeedIds, setSelectedNeedIds] = useState<string[]>([]);
  const [runningNeedIds, setRunningNeedIds] = useState<string[]>([]);
  const [bulkNeedRunning, setBulkNeedRunning] = useState(false);
  const [needJoinActionError, setNeedJoinActionError] = useState<string | null>(null);
  const [needJoinActionSuccessCount, setNeedJoinActionSuccessCount] = useState(0);
  const [joinDialogOpen, setJoinDialogOpen] = useState(false);
  const [explainerOpen, setExplainerOpen] = useState(false);
  useEffect(() => {
    if (!canJoinCampaign || !session.authenticated) setJoinDialogOpen(false);
  }, [canJoinCampaign, session.authenticated]);
  useEffect(() => {
    setJoinDialogOpen(false);
    setSelectedResourceIds([]);
    setSelectedNeedIds([]);
    setJoinActionError(null);
    setNeedJoinActionError(null);
    setJoinActionSuccessCount(0);
    setNeedJoinActionSuccessCount(0);
  }, [campaignId]);
  const storeLinks = useMemo(() => resolveMobileStoreLinks(), []);
  const explainerSlides = useMemo(() => {
    const nextDestination = encodeURIComponent(`/campaigns/${campaignId}`);

    return buildCampaignExplainerSlides(t, {
      isAuthenticated: session.authenticated,
      isCampaignCreator: Boolean(session.account?.id && campaign?.creatorAccountId === session.account.id),
      moderationStatus: campaign?.moderationStatus,
      loginHref: `/login?next=${nextDestination}`,
      registerHref: `/register?next=${nextDestination}`,
      androidUrl: storeLinks.androidUrl,
      iosUrl: storeLinks.iosUrl
    });
  }, [
    campaign?.creatorAccountId,
    campaign?.moderationStatus,
    campaignId,
    session.account?.id,
    session.authenticated,
    storeLinks.androidUrl,
    storeLinks.iosUrl,
    t
  ]);

  const {
    data: myResourcesData,
    loading: myResourcesLoading,
    error: myResourcesError,
    refetch: refetchMyResources
  } = useQuery<MyActiveResourcesForCampaignData, MyActiveResourcesForCampaignVariables>(
    MY_ACTIVE_RESOURCES_FOR_CAMPAIGN_QUERY,
    {
      skip: !joinDialogOpen || !canJoinCampaign || !session.authenticated || !session.account?.id,
      fetchPolicy: "cache-and-network",
      variables: {
        creatorAccountId: session.account?.id ?? "",
        campaignId
      }
    }
  );

  const [requestJoinMutation] = useMutation(REQUEST_RESOURCE_JOIN_MUTATION);
  const [reopenJoinMutation] = useMutation(REOPEN_RESOURCE_JOIN_REQUEST_MUTATION);
  const {
    data: myNeedsData,
    loading: myNeedsLoading,
    error: myNeedsError,
    refetch: refetchMyNeeds
  } = useQuery<MyActiveNeedsForCampaignData, MyActiveNeedsForCampaignVariables>(
    MY_ACTIVE_NEEDS_FOR_CAMPAIGN_QUERY,
    {
      skip: !joinDialogOpen || !canJoinCampaign || !session.authenticated || !session.account?.id,
      fetchPolicy: "cache-and-network",
      variables: {
        creatorAccountId: session.account?.id ?? "",
        campaignId
      }
    }
  );
  const [requestNeedJoinMutation] = useMutation(REQUEST_NEED_JOIN_MUTATION);
  const [reopenNeedJoinMutation] = useMutation(REOPEN_NEED_JOIN_REQUEST_MUTATION);

  const pageMeta = buildCampaignPageMeta({
    campaignId,
    campaignTitle: campaign?.title,
    campaignDescription: campaign?.description,
    campaignImageUrl: campaign?.imageUrl
  });

  const activeResources = useMemo(
    () => (myResourcesData?.allResources.nodes ?? []).filter(resource =>
      !resource.expiresAt || Date.parse(resource.expiresAt) > lifecycleNow),
    [myResourcesData?.allResources.nodes, lifecycleNow]
  );
  const activeNeeds = useMemo(
    () => (myNeedsData?.allNeeds.nodes ?? []).filter(need =>
      !need.expiresAt || Date.parse(need.expiresAt) > lifecycleNow),
    [myNeedsData?.allNeeds.nodes, lifecycleNow]
  );

  const statusByResourceId = useMemo(() => {
    return new Map(
      activeResources.map(resource => [resource.id, campaignJoinStatus(resource.campaignResourcesByResourceId.nodes, campaignId, lifecycleNow)])
    );
  }, [activeResources, campaignId, lifecycleNow]);

  const selectedJoinableIds = useMemo(() => {
    return selectedResourceIds.filter(resourceId => {
      const status = statusByResourceId.get(resourceId);
      return status !== undefined && status !== "ACCEPTED" && status !== "PENDING";
    });
  }, [selectedResourceIds, statusByResourceId]);

  const needStatusByNeedId = useMemo(() => {
    return new Map(
      activeNeeds.map(need => [need.id, campaignJoinStatus(need.campaignNeedsByNeedId.nodes, campaignId, lifecycleNow)])
    );
  }, [activeNeeds, campaignId, lifecycleNow]);

  const selectedJoinableNeedIds = useMemo(() => {
    return selectedNeedIds.filter(needId => {
      const status = needStatusByNeedId.get(needId);
      return status !== undefined && status !== "ACCEPTED" && status !== "PENDING";
    });
  }, [selectedNeedIds, needStatusByNeedId]);

  const requestJoinForResource = async (resourceId: string) => {
    if (resolveCampaignParticipationState(campaign) !== "running") return;
    const status = statusByResourceId.get(resourceId);

    if (status === "ACCEPTED" || status === "PENDING") {
      return;
    }

    if (status === "REJECTED") {
      await reopenJoinMutation({
        variables: {
          campaignId,
          resourceId
        }
      });

      return;
    }

    await requestJoinMutation({
      variables: {
        campaignId,
        resourceId
      }
    });
  };

  const handleJoinSingle = async (resourceId: string) => {
    setJoinActionError(null);
    setJoinActionSuccessCount(0);
    setRunningResourceIds(current => [...current, resourceId]);

    try {
      await requestJoinForResource(resourceId);
      setJoinActionSuccessCount(1);
      setSelectedResourceIds(current => current.filter(id => id !== resourceId));
      await refetchMyResources();
    } catch (error) {
      setJoinActionError(
        getUserFacingGraphQLErrorMessage(error as Parameters<typeof getUserFacingGraphQLErrorMessage>[0])
        ?? t("public.resourceJoin.joinFailed")
      );
    } finally {
      setRunningResourceIds(current => current.filter(id => id !== resourceId));
    }
  };

  const handleJoinSelected = async () => {
    if (selectedJoinableIds.length === 0) {
      return;
    }

    setJoinActionError(null);
    setJoinActionSuccessCount(0);
    setBulkRunning(true);

    let successCount = 0;

    try {
      for (const resourceId of selectedJoinableIds) {
        await requestJoinForResource(resourceId);
        successCount += 1;
      }

      setJoinActionSuccessCount(successCount);
      setSelectedResourceIds(current => current.filter(id => !selectedJoinableIds.includes(id)));
      await refetchMyResources();
    } catch (error) {
      setJoinActionError(
        getUserFacingGraphQLErrorMessage(error as Parameters<typeof getUserFacingGraphQLErrorMessage>[0])
        ?? t("public.resourceJoin.joinFailed")
      );
    } finally {
      setBulkRunning(false);
    }
  };

  const toggleSelection = (resourceId: string, checked: boolean) => {
    setSelectedResourceIds(current => {
      if (checked) {
        return current.includes(resourceId) ? current : [...current, resourceId];
      }

      return current.filter(id => id !== resourceId);
    });
  };

  const requestJoinForNeed = async (needId: string) => {
    if (resolveCampaignParticipationState(campaign) !== "running") return;
    const status = needStatusByNeedId.get(needId);

    if (status === "ACCEPTED" || status === "PENDING") {
      return;
    }

    if (status === "REJECTED") {
      await reopenNeedJoinMutation({
        variables: {
          campaignId,
          needId
        }
      });

      return;
    }

    await requestNeedJoinMutation({
      variables: {
        campaignId,
        needId
      }
    });
  };

  const handleNeedJoinSingle = async (needId: string) => {
    setNeedJoinActionError(null);
    setNeedJoinActionSuccessCount(0);
    setRunningNeedIds(current => [...current, needId]);

    try {
      await requestJoinForNeed(needId);
      setNeedJoinActionSuccessCount(1);
      setSelectedNeedIds(current => current.filter(id => id !== needId));
      await refetchMyNeeds();
    } catch (error) {
      setNeedJoinActionError(
        getUserFacingGraphQLErrorMessage(error as Parameters<typeof getUserFacingGraphQLErrorMessage>[0])
        ?? t("public.needJoin.joinFailed")
      );
    } finally {
      setRunningNeedIds(current => current.filter(id => id !== needId));
    }
  };

  const handleNeedJoinSelected = async () => {
    if (selectedJoinableNeedIds.length === 0) {
      return;
    }

    setNeedJoinActionError(null);
    setNeedJoinActionSuccessCount(0);
    setBulkNeedRunning(true);

    let successCount = 0;

    try {
      for (const needId of selectedJoinableNeedIds) {
        await requestJoinForNeed(needId);
        successCount += 1;
      }

      setNeedJoinActionSuccessCount(successCount);
      setSelectedNeedIds(current => current.filter(id => !selectedJoinableNeedIds.includes(id)));
      await refetchMyNeeds();
    } catch (error) {
      setNeedJoinActionError(
        getUserFacingGraphQLErrorMessage(error as Parameters<typeof getUserFacingGraphQLErrorMessage>[0])
        ?? t("public.needJoin.joinFailed")
      );
    } finally {
      setBulkNeedRunning(false);
    }
  };

  const toggleNeedSelection = (needId: string, checked: boolean) => {
    setSelectedNeedIds(current => {
      if (checked) {
        return current.includes(needId) ? current : [...current, needId];
      }

      return current.filter(id => id !== needId);
    });
  };

  const renderJoinStatusChip = (status: CampaignJoinStatus | null) => {
    if (status === "ACCEPTED") {
      return <Chip color="success" label={t("public.resourceJoin.status.joined")} size="small" />;
    }

    if (status === "PENDING") {
      return <Chip color="warning" label={t("public.resourceJoin.status.waitingApproval")} size="small" />;
    }

    if (status === "REJECTED") {
      return <Chip color="default" label={t("public.resourceJoin.status.rejected")} size="small" variant="outlined" />;
    }

    return <Chip label={t("public.resourceJoin.status.notRequested")} size="small" variant="outlined" />;
  };

  const renderNeedJoinStatusChip = (status: CampaignJoinStatus | null) => {
    if (status === "ACCEPTED") {
      return <Chip color="success" label={t("public.needJoin.status.joined")} size="small" />;
    }

    if (status === "PENDING") {
      return <Chip color="warning" label={t("public.needJoin.status.waitingApproval")} size="small" />;
    }

    if (status === "REJECTED") {
      return <Chip color="default" label={t("public.needJoin.status.rejected")} size="small" variant="outlined" />;
    }

    return <Chip label={t("public.needJoin.status.notRequested")} size="small" variant="outlined" />;
  };

  return (
    <PageContainer>
      <Head>
        {plainText(campaign?.title) ? <title>{`${pageMeta.title} | Tope-là`}</title> : null}
        <meta content={pageMeta.description} name="description" />
        <meta content={pageMeta.title} property="og:title" />
        <meta content={pageMeta.description} property="og:description" />
        <meta content={pageMeta.ogImageUrl} property="og:image" />
        <meta content="600" property="og:image:width" />
        <meta content="600" property="og:image:height" />
        <link href={pageMeta.canonicalUrl} rel="canonical" />
      </Head>
      <Box sx={{ py: 6 }}>
        <Stack spacing={2.5}>
          {campaign ? (
            <>
              {session.authenticated && session.account?.id === campaign.creatorAccountId ? (
                <Alert
                  action={
                    <Button
                      component={NextLink}
                      href={`/campaigns/${campaignId}/moderation`}
                      size="small"
                      variant="outlined"
                    >
                      {t("moderationNotes.openModeration")}
                    </Button>
                  }
                  severity="info"
                >
                  {t("public.ownCampaignHint")}
                </Alert>
              ) : null}
              <Card variant="outlined">
                <CardContent>
                  <Stack spacing={1.5}>
                    <Typography component="h1" variant="h4">{campaign.title}</Typography>
                    <Stack direction="row" spacing={1}>
                      <Chip label={campaign.moderationStatus.toLowerCase()} size="small" />
                      <Chip label={availabilityState.toLowerCase()} size="small" />
                    </Stack>
                    <Typography color="text.secondary" variant="body2">
                      {campaign.accountByCreatorAccountId?.displayName
                        ?? campaign.accountByCreatorAccountId?.externalSubject
                        ?? campaign.creatorAccountId}
                    </Typography>
                    {campaign.imageUrl ? (
                      <Box sx={{ display: "flex", justifyContent: "center" }}>
                        <Box
                          alt={campaign.title}
                          component="img"
                          src={campaign.imageUrl}
                          sx={{
                            display: "block",
                            width: "100%",
                            maxWidth: 520,
                            aspectRatio: "1 / 1",
                            objectFit: "cover",
                            borderRadius: 3,
                            border: theme => `1px solid ${theme.palette.divider}`
                          }}
                        />
                      </Box>
                    ) : null}
                    <Typography variant="body1">{campaign.description}</Typography>
                    <Box>
                      <Button
                        onClick={() => setExplainerOpen(true)}
                        variant="outlined"
                      >
                        {t("public.explainer.openButton")}
                      </Button>
                    </Box>
                    <Typography color="text.secondary" variant="caption">{t("labels.theme")}</Typography>
                    <RichTextContent html={campaign.theme} />
                    <Box
                      component="ol"
                      aria-label={t("public.timeline")}
                      sx={{
                        justifyContent: "center",
                        display: "grid",
                        gridTemplateColumns: { xs: "1fr", sm: "repeat(3, minmax(0, 1fr))" },
                        listStyle: "none",
                        m: 0,
                        py: 2,
                        px: 0
                      }}
                    >
                      {([
                        { key: "startAt", label: "labels.start" },
                        { key: "airdropAt", label: "labels.airdrop" },
                        { key: "endAt", label: "labels.end" }
                      ] as const).map(({ key, label }, index) => {
                        const elapsed = Date.parse(campaign[key]) <= now;
                        return (
                        <Box
                          component="li"
                          data-elapsed={elapsed}
                          key={key}
                          sx={{
                            position: "relative",
                            minWidth: 0,
                            pl: { xs: 4, sm: 0 },
                            pr: { xs: 0, sm: 2 },
                            pt: { xs: 0, sm: 4 },
                            pb: { xs: index < 2 ? 3 : 0, sm: 0 },
                            "&::before": {
                              content: '""',
                              position: "absolute",
                              top: 6,
                              left: 0,
                              width: 14,
                              height: 14,
                              borderRadius: "50%",
                              bgcolor: elapsed ? "primary.main" : "background.paper",
                              border: "2px solid",
                              borderColor: "primary.main",
                              boxSizing: "border-box",
                              zIndex: 1
                            },
                            ...(index < 2 ? {
                              "&::after": {
                                content: '""',
                                position: "absolute",
                                bgcolor: "primary.main",
                                opacity: 0.25,
                                top: { xs: 13, sm: 12 },
                                left: { xs: 6, sm: 7 },
                                width: { xs: 2, sm: "100%" },
                                height: { xs: "100%", sm: 2 }
                              }
                            } : {})
                          }}
                        >
                          <Typography variant="subtitle2" color={elapsed ? "primary.main" : "text.primary"}>
                            {t(label)}
                          </Typography>
                          <Typography component="time" dateTime={campaign[key]} color="text.secondary" variant="body2">
                            {formattedDates[key]}
                          </Typography>
                        </Box>
                        );
                      })}
                    </Box>
                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
                      <Stack
                        component="section"
                        aria-labelledby="campaign-airdrop-heading"
                        spacing={1}
                        sx={{ alignItems: "center", justifyContent: "center", p: { xs: 2.5, sm: 3 }, borderRadius: 2, bgcolor: theme => alpha(theme.palette.primary.main, 0.1), border: "1px solid", borderColor: "divider" }}
                      >
                        <Typography component="h2" id="campaign-airdrop-heading" variant="subtitle2">
                          {t("create.fields.airdropAmount")}
                        </Typography>
                        <TokenAmount amount={campaign.airdropAmount} size={64} textColor="inherit" />
                      </Stack>
                      <Stack
                        component="section"
                        aria-labelledby="campaign-multiplier-heading"
                        spacing={1}
                        sx={{ justifyContent: "center", alignItems: "center", p: { xs: 2.5, sm: 3 }, borderRadius: 2, border: "1px solid", borderColor: "divider", bgcolor: "action.hover" }}
                      >
                        <Typography component="h2" id="campaign-multiplier-heading" variant="subtitle2">
                          {t("create.fields.rewardsMultiplier")}
                        </Typography>
                        <Typography sx={{ fontSize: 48, fontWeight: 700, lineHeight: "64px", color: "primary.main" }}>
                          ×{campaign.rewardsMultiplier}
                        </Typography>
                        <Typography color="text.secondary" variant="body2">
                          {t("public.rewardsMultiplierHint")}
                        </Typography>
                      </Stack>
                    </Box>

                    {canJoinCampaign ? (
                      session.authenticated ? (
                        <Box alignItems="center" display="flex" justifyContent="center">
                          <Button sx={{ margin: 2 }} startIcon={<LinkIcon />} onClick={() => setJoinDialogOpen(true)} variant="contained">
                            {t("public.joinDialog.open")}
                          </Button>
                        </Box>
                      ) : (
                        <Alert action={<Button component={NextLink} href={`/login?next=%2Fcampaigns%2F${campaignId}`} size="small" variant="outlined">{t("public.resourceJoin.signInAction")}</Button>} severity="info">
                          {t("public.joinDialog.signInRequired")}
                        </Alert>
                      )
                    ) : (
                      <Alert severity="info">
                        {t(`public.participation.${participationState}`, {
                          start: formattedDates.startAt,
                          end: formattedDates.endAt
                        })}
                      </Alert>
                    )}

                    {(participationState === "running" || participationState === "ended") ? (
                      <PublicCampaignJoinedListings campaignId={campaignId} />
                    ) : null}
                  </Stack>
                </CardContent>
              </Card>

              <CampaignExplainerDialog
                onClose={() => setExplainerOpen(false)}
                open={explainerOpen}
                slides={explainerSlides}
              />

              <Dialog
                aria-labelledby="campaign-join-dialog-title"
                fullWidth
                maxWidth="lg"
                onClose={() => setJoinDialogOpen(false)}
                open={joinDialogOpen && canJoinCampaign && session.authenticated}
              >
                <DialogTitle id="campaign-join-dialog-title">{t("public.joinDialog.title")}</DialogTitle>
                <DialogContent>
                  <Stack spacing={4} sx={{ pt: 1 }}>
                <Stack spacing={2}>
                    <Typography component="h2" variant="h5">{t("public.resourceJoin.title")}</Typography>
                    <Typography color="text.secondary" variant="body2">{t("public.resourceJoin.subtitle")}</Typography>

                    {joinActionSuccessCount > 0 ? (
                      <Alert severity="success">
                        {t("public.resourceJoin.joinSuccess", { count: joinActionSuccessCount })}
                      </Alert>
                    ) : null}
                    {joinActionError ? <Alert severity="error">{joinActionError}</Alert> : null}

                    {!session.authenticated ? (
                      <Alert
                        action={
                          <Button component={NextLink} href={`/login?next=%2Fcampaigns%2F${campaignId}`} size="small" variant="outlined">
                            {t("public.resourceJoin.signInAction")}
                          </Button>
                        }
                        severity="info"
                      >
                        {t("public.resourceJoin.signInRequired")}
                      </Alert>
                    ) : myResourcesLoading ? (
                      <Alert severity="info">{t("public.resourceJoin.loading")}</Alert>
                    ) : myResourcesError ? (
                      <Alert severity="error">
                        {getUserFacingGraphQLErrorMessage(myResourcesError) ?? t("public.resourceJoin.loadingFailed")}
                      </Alert>
                    ) : activeResources.length === 0 ? (
                      <Alert severity="info">{t("public.resourceJoin.empty")}</Alert>
                    ) : (
                      <>
                        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1.5}>
                          <Typography color="text.secondary" variant="body2">
                            {selectedJoinableIds.length > 0
                              ? t("public.resourceJoin.selectedCount", { count: selectedJoinableIds.length })
                              : t("public.resourceJoin.noneSelected")}
                          </Typography>
                          <Button
                            disabled={selectedJoinableIds.length === 0 || bulkRunning}
                            onClick={() => void handleJoinSelected()}
                            variant="contained"
                          >
                            {bulkRunning
                              ? t("public.resourceJoin.joiningSelected")
                              : t("public.resourceJoin.joinSelected")}
                          </Button>
                        </Stack>

                        <Box sx={centeredResponsiveListingCardGridSx}>
                          {activeResources.map(resource => {
                            const status = statusByResourceId.get(resource.id) ?? null;
                            const isJoinDisabled = status === "ACCEPTED" || status === "PENDING";
                            const isRunning = runningResourceIds.includes(resource.id);
                            const creatorLabel = resource.accountByCreatorAccountId?.displayName
                              ?? resource.accountByCreatorAccountId?.externalSubject
                              ?? resource.creatorAccountId;

                            return (
                              <ResourceCard
                                cardMaxWidth={400}
                                onClick={() => void router.push(`/resources/${resource.id}`)}
                                actions={
                                  <Stack spacing={1}>
                                    <CampaignListingFeedback
                                      relation={effectiveCampaignRelation(resource.campaignResourcesByResourceId.nodes, lifecycleNow)}
                                      locked={campaignSelectionLocked(effectiveCampaignRelation(resource.campaignResourcesByResourceId.nodes, lifecycleNow), lifecycleNow)} />
                                    <FormControlLabel
                                      control={(
                                        <Checkbox
                                          checked={selectedResourceIds.includes(resource.id)}
                                          disabled={isJoinDisabled || isRunning || bulkRunning}
                                          onChange={event => toggleSelection(resource.id, event.target.checked)}
                                        />
                                      )}
                                      label={t("public.resourceJoin.selectResource")}
                                    />
                                    <Button
                                      disabled={isJoinDisabled || isRunning || bulkRunning}
                                      onClick={() => void handleJoinSingle(resource.id)}
                                      size="small"
                                      variant="contained"
                                    >
                                      {isRunning
                                        ? t("public.resourceJoin.joiningSingle")
                                        : status === "REJECTED" ? t("listingLifecycle.resubmit")
                                        : t("public.resourceJoin.joinSingle")}
                                    </Button>
                                  </Stack>
                                }
                                chips={
                                  <>
                                    {renderJoinStatusChip(status)}
                                    {resource.categoryLabels.slice(0, 2).map(label => (
                                      <Chip key={`${resource.id}-${label}`} label={label} size="small" variant="outlined" />
                                    ))}
                                  </>
                                }
                                creatorName={creatorLabel}
                                onCreatorClick={() => void router.push(`/accounts/${resource.creatorAccountId}`)}
                                description={resource.description}
                                expiresAt={resource.expiresAt}
                                tokenAmount={resource.defaultTokenAmount}
                                imageUrls={resource.imageUrls ?? []}
                                key={resource.id}
                                location={resource.location}
                                title={resource.title}
                              />
                            );
                          })}
                        </Box>
                      </>
                    )}
              </Stack>

              <Stack spacing={2}>
                <Typography component="h2" variant="h5">{t("public.needJoin.title")}</Typography>
                <Typography color="text.secondary" variant="body2">{t("public.needJoin.subtitle")}</Typography>

                {needJoinActionSuccessCount > 0 ? (
                  <Alert severity="success">
                    {t("public.needJoin.joinSuccess", { count: needJoinActionSuccessCount })}
                  </Alert>
                ) : null}
                {needJoinActionError ? <Alert severity="error">{needJoinActionError}</Alert> : null}

                {!session.authenticated ? (
                  <Alert
                    action={
                      <Button component={NextLink} href={`/login?next=%2Fcampaigns%2F${campaignId}`} size="small" variant="outlined">
                        {t("public.needJoin.signInAction")}
                      </Button>
                    }
                    severity="info"
                  >
                    {t("public.needJoin.signInRequired")}
                  </Alert>
                ) : myNeedsLoading ? (
                  <Alert severity="info">{t("public.needJoin.loading")}</Alert>
                ) : myNeedsError ? (
                  <Alert severity="error">
                    {getUserFacingGraphQLErrorMessage(myNeedsError) ?? t("public.needJoin.loadingFailed")}
                  </Alert>
                ) : activeNeeds.length === 0 ? (
                  <Alert severity="info">{t("public.needJoin.empty")}</Alert>
                ) : (
                  <>
                    <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1.5}>
                      <Typography color="text.secondary" variant="body2">
                        {selectedJoinableNeedIds.length > 0
                          ? t("public.needJoin.selectedCount", { count: selectedJoinableNeedIds.length })
                          : t("public.needJoin.noneSelected")}
                      </Typography>
                      <Button
                        disabled={selectedJoinableNeedIds.length === 0 || bulkNeedRunning}
                        onClick={() => void handleNeedJoinSelected()}
                        variant="contained"
                      >
                        {bulkNeedRunning
                          ? t("public.needJoin.joiningSelected")
                          : t("public.needJoin.joinSelected")}
                      </Button>
                    </Stack>

                    <Box sx={centeredResponsiveListingCardGridSx}>
                      {activeNeeds.map(need => {
                        const status = needStatusByNeedId.get(need.id) ?? null;
                        const isJoinDisabled = status === "ACCEPTED" || status === "PENDING";
                        const isRunning = runningNeedIds.includes(need.id);
                        const creatorLabel = need.accountByCreatorAccountId?.displayName
                          ?? need.accountByCreatorAccountId?.externalSubject
                          ?? need.creatorAccountId;

                        return (
                          <NeedCard
                            cardMaxWidth={400}
                            onClick={() => void router.push(`/needs/${need.id}`)}
                            actions={
                              <Stack spacing={1}>
                                <CampaignListingFeedback
                                  relation={effectiveCampaignRelation(need.campaignNeedsByNeedId.nodes, lifecycleNow)}
                                  locked={campaignSelectionLocked(effectiveCampaignRelation(need.campaignNeedsByNeedId.nodes, lifecycleNow), lifecycleNow)} />
                                <FormControlLabel
                                  control={(
                                    <Checkbox
                                      checked={selectedNeedIds.includes(need.id)}
                                      disabled={isJoinDisabled || isRunning || bulkNeedRunning}
                                      onChange={event => toggleNeedSelection(need.id, event.target.checked)}
                                    />
                                  )}
                                  label={t("public.needJoin.selectNeed")}
                                />
                                <Button
                                  disabled={isJoinDisabled || isRunning || bulkNeedRunning}
                                  onClick={() => void handleNeedJoinSingle(need.id)}
                                  size="small"
                                  variant="contained"
                                >
                                  {isRunning
                                    ? t("public.needJoin.joiningSingle")
                                    : status === "REJECTED" ? t("listingLifecycle.resubmit")
                                    : t("public.needJoin.joinSingle")}
                                </Button>
                              </Stack>
                            }
                            chips={
                              <>
                                {renderNeedJoinStatusChip(status)}
                                <Chip label={need.intensity.toLowerCase()} size="small" variant="outlined" />
                              </>
                            }
                            creatorName={creatorLabel}
                            onCreatorClick={() => void router.push(`/accounts/${need.creatorAccountId}`)}
                            description={need.description}
                            expiresAt={need.expiresAt}
                            tokenAmount={need.proposedTopesAmount}
                            imageUrls={need.imageUrls ?? []}
                            key={need.id}
                            title={need.title}
                          />
                        );
                      })}
                    </Box>
                  </>
                )}
              </Stack>
                  </Stack>
                </DialogContent>
                <DialogActions>
                  <Button onClick={() => setJoinDialogOpen(false)}>{t("public.joinDialog.close")}</Button>
                </DialogActions>
              </Dialog>
            </>
          ) : <Alert severity="warning">{t("public.empty")}</Alert>}
        </Stack>
      </Box>
    </PageContainer>
  );
}

export const getServerSideProps: GetServerSideProps<PublicCampaignDetailPageProps> = async context => {
  const rawCampaignId = context.params?.campaignId;

  if (typeof rawCampaignId !== "string") {
    return { notFound: true };
  }

  const locale = getLanguageFromHeaders(context.req.headers);

  const data = await fetchServerGraphql<PublicCampaignDetailData>(PUBLIC_CAMPAIGN_DETAIL_SSR_QUERY, {
    campaignId: rawCampaignId
  }, locale);

  if (!data?.campaignById) {
    return { notFound: true };
  }

  return {
    props: {
      campaignId: rawCampaignId,
      initialCampaign: data.campaignById
    }
  };
};


