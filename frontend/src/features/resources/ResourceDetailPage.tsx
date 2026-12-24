import NextLink from "next/link";
import Head from "next/head";
import { useRouter } from "next/router";
import { useQuery } from "@apollo/client/react";
import ArrowBackIosNewIcon from "@mui/icons-material/ArrowBackIosNew";
import ArrowForwardIosIcon from "@mui/icons-material/ArrowForwardIos";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Stack,
  Typography
} from "@mui/material";
import { APIProvider, Map as GoogleMap, Marker } from "@vis.gl/react-google-maps";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthProvider";
import { RESOURCE_CONVERSATION_LOOKUP_QUERY } from "../chat/chat.queries";
import { RichTextContent } from "../../components/richText/RichTextContent";
import { IntensityDisplay } from "../../components/IntensityPicker";
import { AvatarIconButton } from "../ui/AvatarIconButton";
import { StartConversationButton } from "../chat/StartConversationDialog";
import { ResourceBidDialog } from "./ResourceBidDialog";
import { RESOURCE_BIDS_FOR_RESOURCE_QUERY, RESOURCE_CATEGORY_OPTIONS_QUERY } from "./resources.queries";
import type { ResourceBidStatus, ResourceBidSummary, ResourceIntensity } from "./types";
import type { ResourceCategoryOption } from "./types";
import type { ResourceDetailQuery, ResourceBidsForResourceQuery, ResourceCategoryOptionsQuery, ResourceConversationLookupQuery } from "../../graphql/generated";
import { PageContainer } from "../../components/PageContainer";
import { formatSiteDateTime } from "../shared/publicDateTime";
import { ListingCampaignBadge, useListingCampaign } from "../campaigns/ListingCampaignBadge";
import { PUBLIC_LISTING_STATE_DOCUMENT, RESOURCE_DETAIL_WITH_STATE_DOCUMENT, type PublicListingStateData } from "../shared/publicState";

const MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type ResourceDetailPageProps = {
  resourceId: string;
};

function formatDate(value: string | null, noDateLabel: string, locale: string) {
  if (!value) {
    return noDateLabel;
  }

  return formatSiteDateTime(value, locale);
}

function formatBidStatus(status: ResourceBidStatus, t: (key: string, options?: Record<string, unknown>) => string) {
  return t(`detail.bidStatuses.${status}`, { defaultValue: status.replaceAll("_", " ").toLowerCase() });
}

export function ResourceDetailPage({ resourceId }: ResourceDetailPageProps) {
  const { session, status } = useAuth();
  return <ResourceDetailContent key={JSON.stringify([resourceId, status, session.authenticated, session.account?.id ?? null])} resourceId={resourceId} />;
}

function ResourceDetailContent({ resourceId }: ResourceDetailPageProps) {
  const router = useRouter();
  const { session, status } = useAuth();
  const { t, i18n } = useTranslation("resources");
  const currentAccountId = session.account?.id ?? null;
  const stateQuery = useQuery<PublicListingStateData>(PUBLIC_LISTING_STATE_DOCUMENT, {
    variables: { kind: "resource", id: resourceId },
    skip: status === "loading",
    fetchPolicy: "no-cache"
  });
  const stateReady = !stateQuery.loading && !stateQuery.error && ["ACTIVE", "DELETED", "UNAVAILABLE"].includes(stateQuery.data?.publicListingState ?? "");
  const initiallyDeleted = stateReady && stateQuery.data?.publicListingState === "DELETED";
  const requiresOwner = stateReady && stateQuery.data?.publicListingState !== "ACTIVE";
  const canCheckOwner = status !== "loading" && session.authenticated && Boolean(currentAccountId);
  const { data, loading, error, refetch } = useQuery<ResourceDetailQuery & PublicListingStateData>(RESOURCE_DETAIL_WITH_STATE_DOCUMENT, {
    skip: !stateReady || (requiresOwner && !canCheckOwner),
    variables: { resourceId },
    fetchPolicy: "no-cache"
  });
  const deleted = data ? data.publicListingState === "DELETED" : initiallyDeleted;
  const detailStateValid = !data || ["ACTIVE", "DELETED", "UNAVAILABLE"].includes(data.publicListingState ?? "");
  const detail = data?.resourceById?.id === resourceId ? data.resourceById : null;
  const isDetailOwner = session.authenticated && Boolean(currentAccountId) && detail?.creatorAccountId === currentAccountId;
  const resource = stateReady && !loading && !error && detailStateValid
    && ((data?.publicListingState === "ACTIVE" && (isDetailOwner || (detail?.isActive && (!detail.expiresAt || new Date(detail.expiresAt).getTime() > Date.now()))))
      || (data?.publicListingState === "DELETED" && isDetailOwner))
    && (!requiresOwner || isDetailOwner) ? detail : null;
  const campaign = useListingCampaign("resource", resource?.id ?? null);
  const isCreatorEarly = resource?.creatorAccountId === currentAccountId;
  const { data: bidsData, refetch: refetchBids } = useQuery<ResourceBidsForResourceQuery>(RESOURCE_BIDS_FOR_RESOURCE_QUERY, {
    // This is a readiness guard, not authorization. PostgreSQL RLS scopes bids
    // to the bidder/resource owner for both regular accounts and admins.
    skip: !resource || !session.authenticated || !currentAccountId,
    variables: { resourceId }
  });
  const { data: categoryData } = useQuery<ResourceCategoryOptionsQuery>(RESOURCE_CATEGORY_OPTIONS_QUERY, { skip: !resource });
  const { data: conversationData, loading: conversationLoading } = useQuery<ResourceConversationLookupQuery>(RESOURCE_CONVERSATION_LOOKUP_QUERY, {
    skip: !resource || !currentAccountId || !resource.creatorAccountId || resource.creatorAccountId === currentAccountId,
    variables: {
      resourceId,
      ownerAccountId: resource?.creatorAccountId,
      bidderAccountId: currentAccountId
    }
  });

  const isCreator = isCreatorEarly;
  const resourceBids = [...(bidsData?.resourceBidsByResourceId?.nodes ?? [])].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  );
  const latestReceivedBid = isCreator ? resourceBids[0] ?? null : null;
  const existingBid = resourceBids.find(bid => bid.bidderAccountId === currentAccountId) ?? null;
  const existingConversationId =
    conversationData?.resourceConversationByResourceIdAndOwnerAccountIdAndBidderAccountId?.id ?? null;
  const isExpired = resource?.expiresAt ? new Date(resource.expiresAt).getTime() <= Date.now() : false;
  const creatorLabel = resource?.accountByCreatorAccountId?.displayName
    ?? resource?.accountByCreatorAccountId?.externalSubject
    ?? resource?.creatorAccountId
    ?? t("detail.unknownAccount");
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const imageUrls = resource?.imageUrls ?? [];
  const currentImageUrl = imageUrls[currentImageIndex] ?? null;
  const isFrench = i18n.language.toLowerCase().startsWith("fr");
  const localizedCategoryByLabel = useMemo(() => {
    const map = new Map<string, string>();

    for (const category of categoryData?.allResourceCategories?.nodes ?? []) {
      const localizedLabel = isFrench ? category.labelFr : category.label;
      map.set(category.label, localizedLabel);
      map.set(category.labelFr, localizedLabel);
    }

    return map;
  }, [categoryData?.allResourceCategories?.nodes, isFrench]);
  const natureLabels = [
    resource?.isProduct ? t("form.isProduct") : null,
    resource?.isService ? t("form.isService") : null
  ].filter((value): value is string => Boolean(value));
  const exchangeLabels = [
    resource?.canBeGiven ? t("form.canBeGiven") : null,
    resource?.canBeExchanged ? t("form.canBeExchanged") : null
  ].filter((value): value is string => Boolean(value));
  const deliveryLabels = [
    resource?.canBeTakenAway ? t("form.canBeTakenAway") : null,
    resource?.canBeDelivered ? t("form.canBeDelivered") : null
  ].filter((value): value is string => Boolean(value));
  const locationLabel = resource?.location?.trim() ?? "";
  const latitude = Number(resource?.latitude);
  const longitude = Number(resource?.longitude);
  const hasCompleteLocation = locationLabel.length > 0 && Number.isFinite(latitude) && Number.isFinite(longitude);

  useEffect(() => {
    setCurrentImageIndex(0);
  }, [resource?.id]);

  if (status !== "loading" && (stateQuery.error || (!stateQuery.loading && !stateReady) || !detailStateValid)) {
    return <Alert severity="error">{t("detail.stateError")}</Alert>;
  }

  if (status === "loading" || stateQuery.loading || loading) {
    return <Alert severity="info">{t("detail.loading")}</Alert>;
  }

  if (error) {
    return <Alert severity="error">{t("detail.stateError")}</Alert>;
  }

  if (deleted && !resource) {
    return <><Head><meta content="noindex, nofollow" name="robots" /></Head><Alert severity="warning">{t("detail.deleted")}</Alert></>;
  }

  if (!resource) {
    return <Alert severity="warning">{t("detail.notAvailable")}</Alert>;
  }

  return (
    <PageContainer>
      {requiresOwner || deleted ? <Head><meta content="noindex, nofollow" name="robots" /></Head> : resource.title?.trim() ? (
        <Head><title>{`${resource.title.trim()} | Tope-là`}</title></Head>
      ) : null}
      <Box sx={{ py: 6 }}>
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2} sx={{ mb: 3 }}>
          <Box>
            <Typography component="h1" gutterBottom variant="h4">
              {resource.title}
            </Typography>
            <Stack alignItems="center" direction="row" spacing={1}>
              <AvatarIconButton
                displayName={creatorLabel}
                imageUrl={resource.accountByCreatorAccountId?.avatarUrl}
                onClick={() => {
                  void router.push(`/accounts/${resource.creatorAccountId}`);
                }}
              />
              <Button
                color="inherit"
                onClick={() => {
                  void router.push(`/accounts/${resource.creatorAccountId}`);
                }}
                sx={{ minWidth: 0, px: 0.5 }}
              >
                {creatorLabel}
              </Button>
            </Stack>
          </Box>

          {session.authenticated && !isCreator ? (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <StartConversationButton
                buttonLabel={t("detail.chat")}
                contextId={resource.id}
                disabled={!resource.isActive || isExpired}
                disabledReason={!resource.isActive || isExpired ? t("detail.notAcceptingBids") : null}
                existingConversationId={existingConversationId}
                kind="resource"
                lookupLoading={conversationLoading}
                otherAccountId={resource.creatorAccountId}
                title={resource.title}
              />
              <ResourceBidDialog
                defaultTokenAmount={resource.defaultTokenAmount}
                disabled={!resource.isActive || isExpired}
                disabledReason={!resource.isActive || isExpired ? t("detail.notAcceptingBids") : null}
                existingBid={existingBid ?? undefined}
                resourceId={resource.id}
                resourceTitle={resource.title}
                onSubmitted={() => {
                  void refetch();
                  void refetchBids();
                }}
              />
            </Stack>
          ) : null}

        </Stack>

        {session.authenticated && isCreator ? (
          <Alert severity={isCreator ? "success" : "info"} sx={{ mb: 2 }}>
            <Stack
              alignItems={{ xs: "flex-start", sm: "center" }}
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              spacing={1.5}
            >
              <Typography variant="body2">
                {isCreator
                  ? t("detail.creatorHint")
                  : t("detail.bidderHint")}
              </Typography>
              {isCreator ? (
                <Button
                  component={NextLink}
                  href={`/resources/create?resourceId=${resource.id}`}
                  size="small"
                  variant="contained"
                >
                  {t("page.editTitle")}
                </Button>
              ) : null}
            </Stack>
          </Alert>
        ) : session.authenticated && existingBid ? (
          <Alert severity="info" sx={{ mb: 2 }}>
            <Stack
              alignItems={{ xs: "flex-start", sm: "center" }}
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              spacing={1.5}
            >
              <Typography variant="body2">
                {t("detail.existingBidHint", { status: formatBidStatus(existingBid.status, t) })}
              </Typography>
              <Button component={NextLink} href={`/bids?bidId=${existingBid.id}`} size="small" variant="outlined">
                {t("detail.viewLatestBid")}
              </Button>
            </Stack>
          </Alert>
        ) : !session.authenticated ? (
          <Alert severity="info" sx={{ mb: 2 }}>
            {t("detail.signInHint")}
          </Alert>
        ): null}

        {session.authenticated && isCreator && latestReceivedBid ? (
          <Alert severity="info" sx={{ mb: 2 }}>
            <Stack
              alignItems={{ xs: "flex-start", sm: "center" }}
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              spacing={1.5}
            >
              <Typography variant="body2">
                {t("detail.receivedBidsHint")}
              </Typography>
              <Button component={NextLink} href={`/bids?bidId=${latestReceivedBid.id}`} size="small" variant="outlined">
                {t("detail.viewLatestReceivedBid")}
              </Button>
            </Stack>
          </Alert>
        ) : null}

        {!resource.isActive ? (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t("detail.inactiveWarning")}
          </Alert>
        ) : null}

        {isExpired ? (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t("detail.expiredWarning")}
          </Alert>
        ) : null}

        <Card sx={{ mb: 3 }} variant="outlined">
          <CardContent>
            <Stack spacing={2.5}>
              <>
                  <Box
                    sx={{
                      alignItems: "center",
                      display: "flex",
                      justifyContent: "center",
                      gap: 1
                    }}
                  >
                    <IconButton
                      disabled={currentImageIndex === 0 || imageUrls.length <= 1}
                      onClick={() => setCurrentImageIndex((prev) => Math.max(0, prev - 1))}
                      size="large"
                      sx={(theme) => ({
                        display: imageUrls.length <= 1 ? "none" : "inline-flex",
                        visibility: currentImageIndex === 0 || imageUrls.length <= 1 ? "hidden" : "visible",
                        bgcolor: theme.palette.mode === "dark" ? "rgba(0, 0, 0, 0.78)" : "rgba(255, 255, 255, 0.94)",
                        border: `1px solid ${theme.palette.divider}`,
                        color: theme.palette.mode === "dark" ? theme.palette.grey[100] : theme.palette.grey[900],
                        height: { xs: 32, sm: 56 },
                        width: { xs: 32, sm: 56 },
                        flexShrink: 0,
                        transition: "transform 140ms ease, box-shadow 140ms ease, background-color 140ms ease",
                        "&:hover": {
                          bgcolor: theme.palette.mode === "dark" ? "rgba(0, 0, 0, 0.9)" : "rgba(255, 255, 255, 1)",
                          boxShadow: theme.shadows[5],
                          transform: "translateY(-1px) scale(1.08)"
                        },
                        "&:active": {
                          transform: "scale(0.96)"
                        }
                      })}
                    >
                      <ArrowBackIosNewIcon fontSize="medium" />
                    </IconButton>

                    <Box
                      sx={{
                        alignItems: "center",
                        bgcolor: currentImageUrl ? "grey.100" : "grey.50",
                        backgroundImage: currentImageUrl ? `url(${currentImageUrl})` : "none",
                        backgroundPosition: "center",
                        backgroundSize: "cover",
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
                      {!currentImageUrl ? (
                        <Stack alignItems="center" spacing={1}>
                          <ImageOutlinedIcon aria-hidden="true" sx={{ fontSize: 48 }} />
                          <Typography variant="body2">{t("detail.noImageYet")}</Typography>
                        </Stack>
                      ) : null}
                      {campaign ? <ListingCampaignBadge campaign={campaign} /> : null}
                    </Box>

                    <IconButton
                      disabled={currentImageIndex >= imageUrls.length - 1 || imageUrls.length <= 1}
                      onClick={() => setCurrentImageIndex((prev) => Math.min(imageUrls.length - 1, prev + 1))}
                      size="large"
                      sx={(theme) => ({
                        display: imageUrls.length <= 1 ? "none" : "inline-flex",
                        visibility: currentImageIndex >= imageUrls.length - 1 || imageUrls.length <= 1 ? "hidden" : "visible",
                        bgcolor: theme.palette.mode === "dark" ? "rgba(0, 0, 0, 0.78)" : "rgba(255, 255, 255, 0.94)",
                        border: `1px solid ${theme.palette.divider}`,
                        color: theme.palette.mode === "dark" ? theme.palette.grey[100] : theme.palette.grey[900],
                        height: { xs: 32, sm: 56 },
                        width: { xs: 32, sm: 56 },
                        flexShrink: 0,
                        transition: "transform 140ms ease, box-shadow 140ms ease, background-color 140ms ease",
                        "&:hover": {
                          bgcolor: theme.palette.mode === "dark" ? "rgba(0, 0, 0, 0.9)" : "rgba(255, 255, 255, 1)",
                          boxShadow: theme.shadows[5],
                          transform: "translateY(-1px) scale(1.08)"
                        },
                        "&:active": {
                          transform: "scale(0.96)"
                        }
                      })}
                    >
                      <ArrowForwardIosIcon fontSize="medium" />
                    </IconButton>
                  </Box>

                  {imageUrls.length > 1 ? (
                    <Stack direction="row" justifyContent="center" spacing={0.75}>
                      {imageUrls.map((_, index) => (
                        <Box
                          key={`detail-image-dot-${index}`}
                          sx={(theme) => ({
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            bgcolor: index === currentImageIndex ? theme.palette.primary.main : theme.palette.action.disabled
                          })}
                        />
                      ))}
                    </Stack>
                  ) : null}
              </>
              <Stack spacing={0.5}>
                <Typography color="text.secondary" variant="overline">
                  {t("form.descriptionLabel")}
                </Typography>
                <RichTextContent emptyFallback={t("detail.noDescription")} html={resource.description ?? ""} />
              </Stack>

              <Stack spacing={0.5} direction={{ xs: 'column', sm:'row' }} gap={2}>
                <Stack flexBasis={hasCompleteLocation ? "50%" : "100%"}>
                  <Stack spacing={0.5}>
                    <Typography color="text.secondary" variant="overline">
                      {t("form.intensityLabel")}
                    </Typography>
                    <IntensityDisplay compact intensity={resource.intensity} tokenAmount={resource.defaultTokenAmount} />
                  </Stack>

                  <Stack spacing={0.5}>
                    <Typography color="text.secondary" variant="overline">
                      {t("form.categoriesLabel")}
                    </Typography>
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {resource.categoryLabels?.length === 0 ? (
                        <Chip label={t("categories.noCategories")} size="small" variant="outlined" />
                      ) : (resource.categoryLabels ?? []).map(label => (
                        <Chip
                          key={`${resource.id}-category-${label}`}
                          color="primary"
                          label={localizedCategoryByLabel.get(label ?? "") ?? label}
                          size="small"
                          variant="outlined"
                        />
                      ))}
                    </Stack>
                  </Stack>

                  <Stack spacing={0.5}>
                    <Typography color="text.secondary" variant="overline">
                      {t("form.resourceTypeTitle")}
                    </Typography>
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {natureLabels.map(label => (
                        <Chip key={`nature-${label}`} label={label} size="small" variant="outlined" />
                      ))}
                    </Stack>
                  </Stack>

                  <Stack spacing={0.5}>
                    <Typography color="text.secondary" variant="overline">
                      {t("filters.canBeExchanged")}
                    </Typography>
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {exchangeLabels.map(label => (
                        <Chip key={`exchange-${label}`} label={label} size="small" variant="outlined" />
                      ))}
                    </Stack>
                  </Stack>

                  <Stack spacing={0.5}>
                    <Typography color="text.secondary" variant="overline">
                      {t("filters.canBeDelivered")}
                    </Typography>
                    <Stack direction="row" flexWrap="wrap" gap={1}>
                      {deliveryLabels.map(label => (
                        <Chip key={`delivery-${label}`} label={label} size="small" variant="outlined" />
                      ))}
                    </Stack>
                  </Stack>
                </Stack>

                {hasCompleteLocation ? (
                  <Stack spacing={0.5} flexBasis={hasCompleteLocation ? "50%" : "100%"}>
                    <Typography color="text.secondary" variant="overline">
                      {t("form.locationLabel")}
                    </Typography>
                    <Stack spacing={1.25}>
                      <Typography variant="body2">
                        {locationLabel}
                      </Typography>
                      <Box
                        sx={{
                          borderRadius: 1,
                          overflow: "hidden",
                          width: "100%",
                          aspectRatio: "16 / 9",
                          bgcolor: "grey.100"
                        }}
                      >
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
                        ) : (
                          <Box
                            sx={{
                              alignItems: "center",
                              color: "text.secondary",
                              display: "flex",
                              height: "100%",
                              justifyContent: "center"
                            }}
                          >
                            <Typography variant="caption">{locationLabel}</Typography>
                          </Box>
                        )}
                      </Box>
                    </Stack>
                  </Stack>
                ) : null}
              </Stack>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2.5}>
                <Stack spacing={0.25}>
                  <Typography color="text.secondary" variant="overline">
                    {t("card.expires")}
                  </Typography>
                  <Typography variant="body2">
                    {formatDate(resource.expiresAt, t("card.permanent"), i18n?.language ?? "en")}
                  </Typography>
                </Stack>
                <Stack spacing={0.25}>
                  <Typography color="text.secondary" variant="overline">
                    {t("detail.published")}
                  </Typography>
                  <Typography variant="body2">
                    {formatDate(resource.createdAt, t("card.permanent"), i18n?.language ?? "en")}
                  </Typography>
                </Stack>
              </Stack>
            </Stack>
          </CardContent>
        </Card>

      </Box>
    </PageContainer>
  );
}