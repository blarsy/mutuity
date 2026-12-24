import NextLink from "next/link";
import Head from "next/head";
import { useRouter } from "next/router";
import type { GetServerSideProps } from "next";
import { gql } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import ArrowBackIosNewIcon from "@mui/icons-material/ArrowBackIosNew";
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import { Alert, Box, Button, Card, CardContent, Chip, IconButton, Stack, Typography } from "@mui/material";
import { APIProvider, Map as GoogleMap, Marker } from "@vis.gl/react-google-maps";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../../features/auth/AuthProvider";
import { CLAIM_CONVERSATION_LOOKUP_QUERY } from "../../features/chat/chat.queries";
import { StartConversationButton } from "../../features/chat/StartConversationDialog";
import { NeedClaimDialog } from "../../features/needs/NeedClaimDialog";
import { VIEWER_NEED_CLAIM_QUERY } from "../../features/needs/needClaims.queries";
import type { ViewerNeedClaimQuery } from "../../graphql/generated";
import { RichTextContent } from "../../components/richText/RichTextContent";
import { ZoomableImage } from "../../components/ZoomableImage";
import { IntensityDisplay } from "../../components/IntensityPicker";
import { PageContainer } from "../../components/PageContainer";
import { buildNeedContactLoginHref, shouldShowNeedContactCta } from "../../features/needs/needCta";
import { AvatarIconButton } from "../../features/ui/AvatarIconButton";
import {
  buildNeedPageMeta,
  plainText,
  resolveNeedAvailabilityState,
  type PublicAvailabilityState
} from "../../features/shared/publicPageSeo";
import { fetchServerGraphql, getLanguageFromHeaders } from "../../features/shared/serverGraphql";
import { formatSiteDateTime } from "../../features/shared/publicDateTime";
import { ListingCampaignBadge, useListingCampaign } from "../../features/campaigns/ListingCampaignBadge";
import { PUBLIC_LISTING_STATE_QUERY, type PublicListingStateData } from "../../features/shared/publicState";

const MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type PublicNeedDetailData = {
  publicListingState: string | null;
  needById: {
    id: string;
    creatorAccountId: string;
    title: string;
    description: string | null;
    location: string | null;
    latitude: string | number | null;
    longitude: string | number | null;
    intensity: string;
    proposedTopesAmount: number | null;
    objectRequired: boolean;
    competenceRequired: boolean;
    toolingRequired: boolean;
    multiplePeopleRequired: boolean;
    requiredCompetenceText: string | null;
    requiredToolingText: string | null;
    requiredPeopleCount: number | null;
    imageUrls: Array<string | null> | null;
    createdAt: string;
    expiresAt: string | null;
    isActive: boolean;
    accountByCreatorAccountId: {
      id: string;
      displayName: string | null;
      externalSubject: string;
      avatarUrl: string | null;
    } | null;
  } | null;
};

type NeedDetailsPageProps = {
  needId: string;
  initialNeed: PublicNeedDetailData["needById"];
  deleted?: boolean;
  ownerLookupOnly?: boolean;
};

const PUBLIC_NEED_DETAIL_SSR_QUERY = /* GraphQL */ `
  query PublicNeedDetailSSR($needId: UUID!) {
    publicListingState(pKind: "need", pId: $needId)
    needById(id: $needId) {
      id
      creatorAccountId
      title
      description
      location
      latitude
      longitude
      intensity
      proposedTopesAmount
      objectRequired
      competenceRequired
      toolingRequired
      multiplePeopleRequired
      requiredCompetenceText
      requiredToolingText
      requiredPeopleCount
      imageUrls
      createdAt
      expiresAt
      isActive
      accountByCreatorAccountId {
        id
        displayName
        externalSubject
        avatarUrl
      }
    }
  }
`;

const AUTHENTICATED_NEED_DETAIL_DOCUMENT = gql(PUBLIC_NEED_DETAIL_SSR_QUERY);

type ClaimConversationLookupData = {
  claimConversationByNeedIdAndCreatorAccountIdAndClaimerAccountId: {
    id: string;
  } | null;
};

export default function NeedDetailsPage({ needId, initialNeed, deleted = false, ownerLookupOnly = false }: NeedDetailsPageProps) {
  const router = useRouter();
  const { session, status } = useAuth();
  const { t, i18n } = useTranslation("needs");
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const needsOwnerLookup = deleted || ownerLookupOnly;
  const ownerLookup = useQuery<PublicNeedDetailData>(AUTHENTICATED_NEED_DETAIL_DOCUMENT, {
    skip: !needsOwnerLookup || status === "loading" || !session.authenticated || !session.account?.id,
    variables: { needId },
    fetchPolicy: "no-cache",
    ssr: false
  });
  const ownerNeed = ownerLookup.data?.needById;
  const need = needsOwnerLookup
    ? (!ownerLookup.loading && !ownerLookup.error && session.authenticated && Boolean(session.account?.id) && ["ACTIVE", "DELETED"].includes(ownerLookup.data?.publicListingState ?? "") && ownerNeed?.id === needId && ownerNeed.creatorAccountId === session.account?.id ? ownerNeed : null)
    : initialNeed;
  const campaign = useListingCampaign("need", need?.id ?? null);
  const availabilityState = resolveNeedAvailabilityState(need);
  const pageMeta = buildNeedPageMeta({
    needId,
    needTitle: need?.title,
    needDescription: need?.description
  });
  const imageUrls = (need?.imageUrls ?? [])
    .map(url => url?.trim())
    .filter((url): url is string => Boolean(url && (/^https?:\/\//i.test(url) || /^\/(?!\/)/.test(url))));
  const currentImageUrl = imageUrls[currentImageIndex] ?? null;
  const creatorLabel = need?.accountByCreatorAccountId?.displayName
    ?? need?.accountByCreatorAccountId?.externalSubject
    ?? need?.creatorAccountId
    ?? t("detail.unknownAccount");
  const latitude = Number(need?.latitude);
  const longitude = Number(need?.longitude);
  const hasCompleteLocation = Boolean(need?.location?.trim())
    && need?.latitude !== null
    && need?.latitude !== undefined
    && need?.longitude !== null
    && need?.longitude !== undefined
    && Number.isFinite(latitude)
    && Number.isFinite(longitude);

  useEffect(() => {
    setCurrentImageIndex(0);
  }, [need?.id]);

  const { data: conversationData, loading: conversationLoading, refetch: refetchConversation } = useQuery<ClaimConversationLookupData>(CLAIM_CONVERSATION_LOOKUP_QUERY, {
    skip: !need || !session.authenticated || !session.account?.id || need.creatorAccountId === session.account.id,
    variables: {
      needId,
      creatorAccountId: need?.creatorAccountId,
      claimerAccountId: session.account?.id
    }
  });

  const { data: claimData, loading: claimLoading, error: claimError, refetch: refetchClaim } = useQuery<ViewerNeedClaimQuery>(VIEWER_NEED_CLAIM_QUERY, {
    skip: !need || !session.authenticated || !session.account?.id || need.creatorAccountId === session.account.id,
    variables: { needId, claimerAccountId: session.account?.id }
  });
  const claimUnavailable = !need?.isActive || Boolean(need.expiresAt && new Date(need.expiresAt).getTime() <= Date.now());

  const existingConversationId =
    conversationData?.claimConversationByNeedIdAndCreatorAccountIdAndClaimerAccountId?.id ?? null;

  if (needsOwnerLookup && !need) {
    const waiting = status === "loading" || (session.authenticated && Boolean(session.account?.id) && ownerLookup.loading);
    const lookupFailed = ownerLookup.error || (ownerLookup.data && !["ACTIVE", "DELETED", "UNAVAILABLE"].includes(ownerLookup.data.publicListingState ?? ""));
    return (
      <PageContainer>
        <Head><meta content="noindex, nofollow" name="robots" /></Head>
        <Alert severity={lookupFailed ? "error" : waiting ? "info" : "warning"}>
          {lookupFailed ? t("detail.stateError") : waiting ? t("detail.loading") : deleted && (!ownerLookup.data || ownerLookup.data.publicListingState === "DELETED") ? t("detail.deleted") : t("form.notFound")}
        </Alert>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Head>
        {needsOwnerLookup ? <meta content="noindex, nofollow" name="robots" /> : <>
        {plainText(need?.title) ? <title>{`${pageMeta.title} | Tope-là`}</title> : null}
        <meta content={pageMeta.description} name="description" />
        <meta content={pageMeta.title} property="og:title" />
        <meta content={pageMeta.description} property="og:description" />
        <link href={pageMeta.canonicalUrl} rel="canonical" />
        </>}
      </Head>
      <Box sx={{ py: 6 }}>
        <Stack spacing={2.5}>
          {need ? (
            <>
              <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2}>
                <Box>
                  <Typography component="h1" gutterBottom variant="h4">{need.title}</Typography>
                  <Stack alignItems="center" direction="row" spacing={1}>
                    <AvatarIconButton
                      displayName={creatorLabel}
                      imageUrl={need.accountByCreatorAccountId?.avatarUrl}
                      onClick={() => {
                        void router.push(`/accounts/${need.creatorAccountId}`);
                      }}
                    />
                    <Button
                      color="inherit"
                      onClick={() => {
                        void router.push(`/accounts/${need.creatorAccountId}`);
                      }}
                      sx={{ minWidth: 0, px: 0.5 }}
                    >
                      {creatorLabel}
                    </Button>
                  </Stack>
                </Box>
                <Stack alignItems={{ xs: "stretch", sm: "flex-end" }} spacing={1}>
                  {shouldShowNeedContactCta({
                    authenticated: session.authenticated,
                    viewerAccountId: session.account?.id,
                    creatorAccountId: need.creatorAccountId
                  }) && session.authenticated ? (
                    <Stack direction="row" spacing={1}>
                      <StartConversationButton
                        buttonLabel={t("page.contactCreator")}
                        contextId={need.id}
                        existingConversationId={existingConversationId}
                        kind="need"
                        lookupLoading={conversationLoading}
                        otherAccountId={need.creatorAccountId}
                        title={need.title}
                      />
                      <NeedClaimDialog
                        key={`${need.id}-${session.account?.id}`}
                        iconOnly
                        needId={need.id}
                        needTitle={need.title}
                        existingClaim={claimData?.needClaimByNeedIdAndClaimerAccountId}
                        disabled={claimUnavailable || claimLoading || Boolean(claimError)}
                        disabledReason={claimUnavailable ? t("detail.endedNotice") : null}
                        onClaimed={() => {
                          void refetchClaim().catch(() => {});
                          void refetchConversation().catch(() => {});
                        }}
                      />
                    </Stack>
                  ) : !session.authenticated ? (
                    <Button component={NextLink} href={buildNeedContactLoginHref(need.id)} variant="contained">
                      {t("page.signInToContact")}
                    </Button>
                  ) : null}
                </Stack>
              </Stack>

              {session.authenticated && session.account?.id === need.creatorAccountId ? (
                <Alert severity="success">
                  <Stack
                    alignItems={{ xs: "flex-start", sm: "center" }}
                    direction={{ xs: "column", sm: "row" }}
                    justifyContent="space-between"
                    spacing={1.5}
                  >
                    <Typography variant="body2">{t("detail.creatorHint")}</Typography>
                    <Button component={NextLink} href={`/needs/create?needId=${need.id}`} size="small" variant="contained">
                      {t("page.editTitle")}
                    </Button>
                  </Stack>
                </Alert>
              ) : null}

              <NeedAvailabilityAlert state={availabilityState} t={t} />

              <Card variant="outlined">
                <CardContent>
                  <Stack spacing={2.5}>
                    <>
                        <Box sx={{ alignItems: "center", display: "flex", justifyContent: "center", gap: 1 }}>
                          <IconButton
                            aria-label={t("detail.previousImage")}
                            disabled={currentImageIndex === 0 || imageUrls.length <= 1}
                            onClick={() => setCurrentImageIndex(index => Math.max(0, index - 1))}
                            size="large"
                            sx={{ display: imageUrls.length <= 1 ? "none" : "inline-flex", flexShrink: 0, width: { xs: 32, sm: 56 }, height: { xs: 32, sm: 56 }, visibility: currentImageIndex === 0 || imageUrls.length <= 1 ? "hidden" : "visible" }}
                          >
                            <ArrowBackIosNewIcon />
                          </IconButton>
                          <Box
                            sx={{
                              alignItems: "center",
                              bgcolor: currentImageUrl ? "grey.100" : "grey.50",
                              borderRadius: 3,
                              color: "text.secondary",
                              display: "flex",
                              justifyContent: "center",
                              overflow: "visible",
                              position: "relative",
                              width: "100%",
                              maxWidth: currentImageUrl ? 520 : 200,
                              aspectRatio: "1 / 1"
                            }}
                          >
                            {currentImageUrl ? (
                              <ZoomableImage
                                alt={`${need.title} ${currentImageIndex + 1}`}
                                src={currentImageUrl}
                                sx={{ display: "block", height: "100%", objectFit: "cover", width: "100%" }}
                              />
                            ) : (
                              <Stack alignItems="center" spacing={1}>
                                <ImageOutlinedIcon aria-hidden="true" sx={{ fontSize: 48 }} />
                                <Typography variant="body2">{t("detail.noImage")}</Typography>
                              </Stack>
                            )}
                            {campaign ? <ListingCampaignBadge campaign={campaign} /> : null}
                          </Box>
                          <IconButton
                            aria-label={t("detail.nextImage")}
                            disabled={currentImageIndex >= imageUrls.length - 1 || imageUrls.length <= 1}
                            onClick={() => setCurrentImageIndex(index => Math.min(imageUrls.length - 1, index + 1))}
                            size="large"
                            sx={{ display: imageUrls.length <= 1 ? "none" : "inline-flex", flexShrink: 0, width: { xs: 32, sm: 56 }, height: { xs: 32, sm: 56 }, visibility: currentImageIndex >= imageUrls.length - 1 || imageUrls.length <= 1 ? "hidden" : "visible" }}
                          >
                            <ArrowForwardIosIcon />
                          </IconButton>
                        </Box>
                        {imageUrls.length > 1 ? (
                          <Stack direction="row" justifyContent="center" spacing={0.75}>
                            {imageUrls.map((_, index) => (
                              <Box
                                key={`need-detail-image-dot-${index}`}
                                sx={theme => ({
                                  bgcolor: index === currentImageIndex ? theme.palette.primary.main : theme.palette.action.disabled,
                                  borderRadius: "50%",
                                  height: 8,
                                  width: 8
                                })}
                              />
                            ))}
                          </Stack>
                        ) : null}
                    </>


                    <DetailSection label={t("form.descriptionLabel")}>
                      <RichTextContent emptyFallback={t("detail.noDescription")} html={need.description ?? ""} />
                    </DetailSection>

                    <Stack spacing={0.5} gap={2} direction={{ xs: 'column', sm:'row' }}>
                      <Stack flexBasis={hasCompleteLocation ? "50%" : "100%"}>
                        <DetailSection label={t("form.intensityLabel")}>
                          <IntensityDisplay compact intensity={need.intensity} tokenAmount={need.proposedTopesAmount} />
                        </DetailSection>

                        <DetailSection label={t("form.needNatureLabel")}>
                          <Stack direction="row" flexWrap="wrap" gap={1}>
                            <RequirementChip label={t("form.objectRequired")} required={need.objectRequired} t={t} />
                            <RequirementChip label={t("form.toolingRequired")} required={need.toolingRequired} t={t} />
                            <RequirementChip label={t("form.competenceRequired")} required={need.competenceRequired} t={t} />
                            <RequirementChip label={t("form.multiplePeopleRequired")} required={need.multiplePeopleRequired} t={t} />
                          </Stack>
                          {need.requiredToolingText ? (
                            <Typography variant="body2"><strong>{t("form.requiredToolingLabel")}:</strong> {need.requiredToolingText}</Typography>
                          ) : null}
                          {need.requiredCompetenceText ? (
                            <Typography variant="body2"><strong>{t("form.requiredCompetenceLabel")}:</strong> {need.requiredCompetenceText}</Typography>
                          ) : null}
                          {need.requiredPeopleCount !== null ? (
                            <Typography variant="body2"><strong>{t("form.requiredPeopleCountLabel")}:</strong> {need.requiredPeopleCount}</Typography>
                          ) : null}
                        </DetailSection>

                        <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5}>
                          <Stack spacing={0.25}>
                            <Typography color="text.secondary" variant="overline">{t("browse.expires")}</Typography>
                            <Typography variant="body2">{formatDate(need.expiresAt, t("detail.permanent"), i18n.language)}</Typography>
                          </Stack>
                          <Stack spacing={0.25}>
                            <Typography color="text.secondary" variant="overline">{t("detail.published")}</Typography>
                            <Typography variant="body2">{formatDate(need.createdAt, t("detail.unknownDate"), i18n.language)}</Typography>
                          </Stack>
                        </Stack>
                      </Stack>
                      {hasCompleteLocation ? (
                        <Stack flexBasis={"50%"}>  
                          <DetailSection label={t("form.locationLabel")}>
                            <Typography variant="body2">{need.location}</Typography>
                              <Box sx={{ aspectRatio: "16 / 9", bgcolor: "grey.100", borderRadius: 1, overflow: "hidden", width: "100%" }}>
                                {MAPS_API_KEY ? (
                                  <APIProvider apiKey={MAPS_API_KEY}>
                                    <GoogleMap
                                      center={{ lat: latitude, lng: longitude }}
                                      defaultZoom={14}
                                      disableDefaultUI={false}
                                      clickableIcons={false}
                                      mapTypeControl={false}
                                      streetViewControl={false}
                                      fullscreenControl={false}
                                      style={{ width: "100%", height: "100%" }}
                                    >
                                      <Marker position={{ lat: latitude, lng: longitude }} />
                                    </GoogleMap>
                                  </APIProvider>
                                ) : null}
                              </Box>
                          </DetailSection>
                        </Stack>
                      ) : null}
                    </Stack>

                  </Stack>
                </CardContent>
              </Card>
            </>
          ) : <Alert severity="warning">{t("form.notFound")}</Alert>}
        </Stack>
      </Box>
    </PageContainer>
  );
}

function formatDate(value: string | null, fallback: string, language: string) {
  if (!value) {
    return fallback;
  }

  const formatted = formatSiteDateTime(value, language);
  if (!formatted || formatted === value) {
    return fallback;
  }

  return formatted;
}

function DetailSection({ children, label }: { children: ReactNode; label: string }) {
  return (
    <Stack spacing={0.75}>
      <Typography color="text.secondary" variant="overline">{label}</Typography>
      {children}
    </Stack>
  );
}

function RequirementChip({
  label,
  required,
  t
}: {
  label: string;
  required: boolean;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  return <Chip label={`${label}: ${t(required ? "detail.required" : "detail.notRequired")}`} size="small" variant="outlined" />;
}

function NeedAvailabilityAlert({
  state,
  t
}: {
  state: PublicAvailabilityState;
  t: (key: string, options?: Record<string, unknown>) => string;
}) {
  if (state === "VISIBLE_DELETED") {
    return <Alert severity="warning">{t("detail.archivedNotice")}</Alert>;
  }

  if (state === "VISIBLE_ENDED") {
    return <Alert severity="info">{t("detail.endedNotice")}</Alert>;
  }

  return null;
}

export const getServerSideProps: GetServerSideProps<NeedDetailsPageProps> = async context => {
  context.res?.setHeader("Cache-Control", "private, no-store");
  const rawNeedId = context.params?.needId;

  if (typeof rawNeedId !== "string") {
    return { notFound: true };
  }

  const language = getLanguageFromHeaders(context.req.headers);

  const state = await fetchServerGraphql<PublicListingStateData>(PUBLIC_LISTING_STATE_QUERY, {
    kind: "need", id: rawNeedId
  }, language).catch(() => null);
  if (!state || !("publicListingState" in state)) {
    return { notFound: true };
  }
  if (state.publicListingState === "DELETED") {
    return { props: { needId: rawNeedId, initialNeed: null, deleted: true } };
  }
  if (state.publicListingState === "UNAVAILABLE") {
    return { props: { needId: rawNeedId, initialNeed: null, ownerLookupOnly: true } };
  }
  if (state.publicListingState !== "ACTIVE") return { notFound: true };

  const data = await fetchServerGraphql<PublicNeedDetailData>(PUBLIC_NEED_DETAIL_SSR_QUERY, {
    needId: rawNeedId
  }, language).catch(() => null);
  if (data?.publicListingState === "DELETED") {
    return { props: { needId: rawNeedId, initialNeed: null, deleted: true } };
  }
  const finalState = await fetchServerGraphql<PublicListingStateData>(PUBLIC_LISTING_STATE_QUERY, {
    kind: "need", id: rawNeedId
  }, language).catch(() => null);
  if (finalState?.publicListingState === "DELETED") {
    return { props: { needId: rawNeedId, initialNeed: null, deleted: true } };
  }
  if (finalState?.publicListingState === "UNAVAILABLE") {
    return { props: { needId: rawNeedId, initialNeed: null, ownerLookupOnly: true } };
  }
  if (finalState?.publicListingState === "ACTIVE" && data?.publicListingState === "ACTIVE" && data.needById?.id === rawNeedId && !data.needById.isActive) {
    return { props: { needId: rawNeedId, initialNeed: null, ownerLookupOnly: true } };
  }
  if (finalState?.publicListingState !== "ACTIVE" || data?.publicListingState !== "ACTIVE" || !data.needById || data.needById.id !== rawNeedId) {
    return { notFound: true };
  }

  return {
    props: {
      needId: rawNeedId,
      initialNeed: data.needById
    }
  };
};


