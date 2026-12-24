import Head from "next/head";
import type { GetServerSideProps } from "next";
import { useRouter } from "next/router";
import { useTranslation } from "react-i18next";
import { Alert, Avatar, Box, Card, CardContent, Chip, Link, Stack, Typography } from "@mui/material";
import { APIProvider, Map as GoogleMap, Marker } from "@vis.gl/react-google-maps";
import FacebookIcon from "@mui/icons-material/Facebook";
import InstagramIcon from "@mui/icons-material/Instagram";
import TwitterIcon from "@mui/icons-material/Twitter";
import WebIcon from "@mui/icons-material/Web";
import { useEffect, useState } from "react";

import {
  buildAccountPageMeta,
  plainText,
  resolveAccountAvailabilityState
} from "../../features/shared/publicPageSeo";
import { fetchServerGraphql, getLanguageFromHeaders } from "../../features/shared/serverGraphql";
import { ResourceCard } from "../../features/ui/ResourceCard";
import { NeedCard } from "../../features/ui/NeedCard";
import { listingCardGridSx } from "../../features/ui/listingCardGrid";
import { GiftTokensButton } from "../../features/contribution/GiftTokensButton";
import { PageContainer } from "../../components/PageContainer";
import { PUBLIC_ACCOUNT_STATE_QUERY, type PublicAccountStateData } from "../../features/shared/publicState";

const MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? "";

type ProfileLinkType = "website" | "facebook" | "instagram" | "x";

type ProfileLink = {
  url: string;
  label: string;
  type: ProfileLinkType;
};

type AccountResource = {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  imageUrls: string[];
  expiresAt: string | null;
  intensity: string;
  defaultTokenAmount: number | null;
  isProduct: boolean;
  isService: boolean;
  canBeGiven: boolean;
  canBeExchanged: boolean;
  canBeTakenAway: boolean;
  canBeDelivered: boolean;
};

type AccountNeed = {
  id: string;
  title: string;
  description: string | null;
  imageUrls: string[];
  expiresAt: string | null;
};

type PublicAccountDetailData = {
  publicAccountState: string | null;
  accountById: {
    id: string;
    displayName: string | null;
    externalSubject: string;
    bio: string | null;
    location: string | null;
    latitude: number | null;
    longitude: number | null;
    avatarUrl: string | null;
    profileLinks: unknown;
  } | null;
  allNeeds: {
    nodes: AccountNeed[];
  } | null;
  allResources: {
    nodes: AccountResource[];
  } | null;
};

type AccountDetailsPageProps = {
  accountId: string;
  initialAccount: PublicAccountDetailData["accountById"];
  initialNeeds: AccountNeed[];
  initialResources: AccountResource[];
  deleted?: boolean;
};

const PUBLIC_ACCOUNT_DETAIL_SSR_QUERY = /* GraphQL */ `
  query PublicAccountDetailSSR($accountId: UUID!) {
    publicAccountState(pId: $accountId)
    accountById(id: $accountId) {
      id
      displayName
      externalSubject
      bio
      location
      latitude
      longitude
      avatarUrl
      profileLinks
    }
    allNeeds: activeProfileNeeds(
      pAccountId: $accountId
      first: 5
    ) {
      nodes {
        id
        title
        description
        imageUrls
        expiresAt
      }
    }
    allResources: activeProfileResources(
      pAccountId: $accountId
      first: 5
    ) {
      nodes {
        id
        title
        description
        location
        imageUrls
        expiresAt
        intensity
        defaultTokenAmount
        isProduct
        isService
        canBeGiven
        canBeExchanged
        canBeTakenAway
        canBeDelivered
      }
    }
  }
`;

function ProfileLinkIcon({ type }: { type: ProfileLinkType }) {
  switch (type) {
    case "facebook": return <FacebookIcon color="primary" />;
    case "instagram": return <InstagramIcon color="primary" />;
    case "x": return <TwitterIcon color="primary" />;
    case "website": return <WebIcon color="primary" />;
  }
}

export default function AccountDetailsPage({
  accountId,
  initialAccount,
  initialNeeds,
  initialResources,
  deleted = false
}: AccountDetailsPageProps) {
  const router = useRouter();
  const { t } = useTranslation("common");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const pageMeta = buildAccountPageMeta({
    accountId,
    displayName: initialAccount?.displayName,
    bio: initialAccount?.bio
  });
  const displayName = initialAccount?.displayName || t("publicAccount.fallbackName");
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(token => token[0]?.toUpperCase() || "")
    .join("");
  const hasProfile = Boolean(initialAccount);
  const account = initialAccount;

  const profileLinks: ProfileLink[] = Array.isArray(account?.profileLinks)
    ? (account.profileLinks as ProfileLink[]).filter(l => Boolean(l?.url))
    : [];

  const latitude = Number(account?.latitude);
  const longitude = Number(account?.longitude);
  const hasCompleteLocation =
    Boolean(account?.location?.trim()) &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude);

  if (deleted || resolveAccountAvailabilityState(initialAccount) === "VISIBLE_DELETED") {
    return (
      <PageContainer>
        <Head><meta content="noindex, nofollow" name="robots" /></Head>
        <Alert severity="warning">{t("publicAccount.deleted")}</Alert>
      </PageContainer>
    );
  }

  if (!initialAccount) {
    return <PageContainer><Alert severity="warning">{t("publicAccount.unavailable")}</Alert></PageContainer>;
  }

  return (
    <PageContainer>
      <Head>
        {plainText(initialAccount?.displayName) ? <title>{`${pageMeta.title} | Tope-là`}</title> : null}
        <meta content={pageMeta.description} name="description" />
        <meta content={pageMeta.title} property="og:title" />
        <meta content={pageMeta.description} property="og:description" />
        <link href={pageMeta.canonicalUrl} rel="canonical" />
      </Head>
      <Box sx={{ py: 6 }}>
        <Stack spacing={2.5}>
          <Typography component="h1" variant="h4">{displayName}</Typography>
          {!hasProfile || !account ? (
            <Alert severity="warning">{t("publicAccount.unavailable")}</Alert>
          ) : (
            <Card variant="outlined">
              <CardContent>
                <Stack spacing={2}>
                  <Stack alignItems="center" direction="row" spacing={2}>
                    <Avatar alt={displayName} src={account.avatarUrl || undefined}>
                      {initials}
                    </Avatar>
                    <Typography sx={{ flex: 1, minWidth: 0 }} variant="h6">{displayName}</Typography>
                    <GiftTokensButton key={account.id} recipientAccountId={account.id} recipientDisplayName={displayName} />
                  </Stack>

                  <Stack flexDirection={{ xs: "column", sm: "row" }} spacing={2}>
                    <Stack flexBasis={mounted && hasCompleteLocation && MAPS_API_KEY ? "50%" : "100%"} gap={2}>
                      {account.bio ? (
                        <Typography variant="body1">{account.bio}</Typography>
                      ) : null}

                      {profileLinks.length > 0 ? (
                        <Stack spacing={0.5}>
                          <Typography color="text.secondary" variant="overline">
                            {t("publicAccount.links")}
                          </Typography>
                          <Stack spacing={0.5}>
                            {profileLinks.map((link, idx) => (
                              <Stack key={idx} alignItems="center" direction="row" spacing={1}>
                                <ProfileLinkIcon type={link.type} />
                                <Link
                                  href={link.url}
                                  rel="noopener noreferrer"
                                  target="_blank"
                                  underline="hover"
                                  variant="body2"
                                >
                                  {link.label || link.url}
                                </Link>
                              </Stack>
                            ))}
                          </Stack>
                        </Stack>
                      ) : null}

                      <Stack direction="row" spacing={1}>
                        <Chip label={t("publicAccount.needsCount", { count: initialNeeds.length })} size="small" />
                        <Chip label={t("publicAccount.resourcesCount", { count: initialResources.length })} size="small" />
                      </Stack>
                    </Stack>
                    
                    {account.location ? (
                      <Stack spacing={1} flexBasis="50%">
                        <Typography color="text.secondary" variant="body2">{account.location}</Typography>
                        {mounted && hasCompleteLocation && MAPS_API_KEY ? (
                          <Box sx={{ aspectRatio: "16 / 9", borderRadius: 1, overflow: "hidden", width: "100%" }}>
                            <APIProvider apiKey={MAPS_API_KEY}>
                              <GoogleMap
                                center={{ lat: latitude, lng: longitude }}
                                defaultZoom={14}
                                clickableIcons={false}
                                mapTypeControl={false}
                                streetViewControl={false}
                                fullscreenControl={false}
                                style={{ width: "100%", height: "100%" }}
                              >
                                <Marker position={{ lat: latitude, lng: longitude }} />
                              </GoogleMap>
                            </APIProvider>
                          </Box>
                        ) : null}
                      </Stack>
                  ) : null}
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          )}

          <Stack spacing={1}>
            <Typography variant="h6">{t("publicAccount.activeResources")}</Typography>
            {initialResources.length ? (
              <Box sx={listingCardGridSx}>
                {initialResources.map(resource => (
                  <ResourceCard
                    key={resource.id}
                    title={resource.title}
                    creatorName={displayName}
                    onCreatorClick={() => void router.push(`/accounts/${accountId}`)}
                    creatorImageUrl={account?.avatarUrl}
                    description={resource.description}
                    expiresAt={resource.expiresAt}
                    imageUrls={resource.imageUrls}
                    location={resource.location}
                    onClick={() => {
                      void router.push(`/resources/${resource.id}`);
                    }}
                  />
                ))}
              </Box>
            ) : (
              <Typography color="text.secondary" variant="body2">{t("publicAccount.noResources")}</Typography>
            )}
          </Stack>

          <Stack spacing={1}>
            <Typography variant="h6">{t("publicAccount.activeNeeds")}</Typography>
            {initialNeeds.length ? (
              <Box sx={listingCardGridSx}>
                {initialNeeds.map(need => (
                  <Box key={need.id} sx={{ minWidth: 280, maxWidth: { xs: "100%", sm: 500 } }}>
                    <NeedCard
                      title={need.title}
                      creatorName={displayName}
                      creatorImageUrl={account?.avatarUrl}
                      onCreatorClick={() => void router.push(`/accounts/${accountId}`)}
                      description={need.description}
                      expiresAt={need.expiresAt}
                      imageUrls={need.imageUrls}
                      onClick={() => void router.push(`/needs/${need.id}`)}
                    />
                  </Box>
                ))}
              </Box>
            ) : (
              <Typography color="text.secondary" variant="body2">{t("publicAccount.noNeeds")}</Typography>
            )}
          </Stack>
        </Stack>
      </Box>
    </PageContainer>
  );
}

export const getServerSideProps: GetServerSideProps<AccountDetailsPageProps> = async context => {
  context.res?.setHeader("Cache-Control", "private, no-store");
  const rawAccountId = context.params?.accountId;

  if (typeof rawAccountId !== "string") {
    return { notFound: true };
  }

  // PostGraphile expects UUID variables. Keep malformed public URLs renderable
  // as unavailable profiles without issuing a request that can only fail
  // GraphQL variable coercion (for example, the legacy /accounts/account-001).
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawAccountId)) {
    return {
      props: {
        accountId: rawAccountId,
        initialAccount: null,
        initialNeeds: [],
        initialResources: []
      }
    };
  }

  const language = getLanguageFromHeaders(context.req.headers);

  const emptyProps = { accountId: rawAccountId, initialAccount: null, initialNeeds: [], initialResources: [] };
  const state = await fetchServerGraphql<PublicAccountStateData>(PUBLIC_ACCOUNT_STATE_QUERY, {
    id: rawAccountId
  }, language).catch(() => null);
  if (!state || !("publicAccountState" in state)) {
    return { props: emptyProps };
  }
  if (state.publicAccountState === "DELETED") {
    return { props: { ...emptyProps, deleted: true } };
  }
  if (state.publicAccountState !== "ACTIVE") {
    return { props: emptyProps };
  }

  const data = await fetchServerGraphql<PublicAccountDetailData>(PUBLIC_ACCOUNT_DETAIL_SSR_QUERY, {
    accountId: rawAccountId
  }, language).catch(() => null);
  if (data?.publicAccountState === "DELETED") {
    return { props: { ...emptyProps, deleted: true } };
  }

  // Account deletion may occur between fields in the detail operation, even
  // when its response is partial or the account has already become hidden.
  const finalState = await fetchServerGraphql<PublicAccountStateData>(PUBLIC_ACCOUNT_STATE_QUERY, {
    id: rawAccountId
  }, language).catch(() => null);
  if (finalState?.publicAccountState === "DELETED") {
    return { props: { ...emptyProps, deleted: true } };
  }
  if (finalState?.publicAccountState !== "ACTIVE" || data?.publicAccountState !== "ACTIVE" || !data.accountById || data.accountById.id !== rawAccountId || resolveAccountAvailabilityState(data.accountById) !== "VISIBLE_ACTIVE") {
    return { props: emptyProps };
  }

  return {
    props: {
      accountId: rawAccountId,
      initialAccount: data.accountById,
      initialNeeds: data.allNeeds?.nodes ?? [],
      initialResources: data.allResources?.nodes ?? []
    }
  };
};

