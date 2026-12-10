import { apolloClient } from "./client";
import { LISTING_CAMPAIGNS_QUERY } from "./operations";

export interface ListingCampaign {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
}

/** Public link functions expose accepted submissions even when private relations are hidden by RLS. */
export async function fetchListingCampaign(kind: "need" | "resource", listingId: string): Promise<ListingCampaign | null> {
  const { data } = await apolloClient.query<{
    allCampaigns: { nodes: ListingCampaign[] } | null;
    publicCampaignNeedLinks: { nodes: { campaignId: string; needId: string }[] } | null;
    publicCampaignResourceLinks: { nodes: { campaignId: string; resourceId: string }[] } | null;
  }>({ query: LISTING_CAMPAIGNS_QUERY, fetchPolicy: "network-only" });

  const links = kind === "need"
    ? (data?.publicCampaignNeedLinks?.nodes ?? []).filter((link) => link.needId === listingId)
    : (data?.publicCampaignResourceLinks?.nodes ?? []).filter((link) => link.resourceId === listingId);
  const ids = new Set(links.map((link) => link.campaignId));
  const now = Date.now();
  return (data?.allCampaigns?.nodes ?? []).find((campaign) =>
    ids.has(campaign.id) && Date.parse(campaign.startAt) <= now && now < Date.parse(campaign.endAt)
  ) ?? null;
}