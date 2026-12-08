import { useQuery } from "@apollo/client/react";
import { Box, Stack, Typography } from "@mui/material";
import NextLink from "next/link";
import { useTranslation } from "react-i18next";

import type { PublicNeedCampaignFilterQuery, PublicResourceCampaignFilterQuery } from "../../graphql/generated";
import { PUBLIC_NEED_CAMPAIGN_FILTER_QUERY } from "../needs/needs.queries";
import { PUBLIC_RESOURCE_CAMPAIGN_FILTER_QUERY } from "../resources/resources.queries";
import { useCampaignLifecycleNow } from "./campaignListingLifecycle";

type Campaign = { id: string; title: string; startAt: string; endAt: string };

export function useListingCampaign(kind: "need" | "resource", listingId: string | null): Campaign | null {
  const now = useCampaignLifecycleNow();
  // The public link functions expose accepted links only, including to anonymous viewers.
  const { data } = useQuery<PublicNeedCampaignFilterQuery & PublicResourceCampaignFilterQuery>(
    kind === "need" ? PUBLIC_NEED_CAMPAIGN_FILTER_QUERY : PUBLIC_RESOURCE_CAMPAIGN_FILTER_QUERY,
    { skip: !listingId, fetchPolicy: "network-only", pollInterval: 30_000 }
  );
  const links = kind === "need"
    ? (data?.publicCampaignNeedLinks?.nodes ?? []).filter(link => link.needId === listingId)
    : (data?.publicCampaignResourceLinks?.nodes ?? []).filter(link => link.resourceId === listingId);
  const campaignIds = new Set(links.map(link => link.campaignId));
  return (data?.allCampaigns?.nodes ?? []).find(campaign =>
    campaignIds.has(campaign.id)
    && Date.parse(campaign.startAt) <= now
    && now < Date.parse(campaign.endAt)
  ) ?? null;
}

export function ListingCampaignBadge({ campaign }: { campaign: Campaign }) {
  const { t } = useTranslation("campaigns");
  return (
    <Box
      component={NextLink}
      href={`/campaigns/${campaign.id}`}
      sx={{
        position: "absolute", left: "-4%", bottom: "calc(-4% + 40px)",
        transform: "rotate(15deg)", transformOrigin: "left bottom",
        bgcolor: "primary.light", color: "common.white", textDecoration: "none",
        p: 1, maxWidth: "65%", boxShadow: 3, borderRadius: 5,
        "&:focus-visible": { outline: "3px solid white", outlineOffset: 3 }
      }}
    >
      <Typography variant="caption" component="div" sx={{ color: "inherit", lineHeight: 1.2, textAlign: "center" }}>
        {t("listingBadge.title", { defaultValue: "takes part in the campaign" })}
      </Typography>
      <Stack direction="row" alignItems="center" spacing={1}>
        <Box component="img" src="/topela/notifications/campaign.svg" alt="" sx={{ width: 28, height: 28, flexShrink: 0 }} />
        <Typography variant="body2" sx={{ color: "inherit", fontWeight: "bold", overflowWrap: "anywhere", lineHeight: 1.2 }}>
          {campaign.title}
        </Typography>
      </Stack>
    </Box>
  );
}