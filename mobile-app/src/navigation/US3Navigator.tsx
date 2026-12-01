import React, { useEffect, useMemo, useState } from "react";

import { MyCampaignsScreen } from "../screens/campaigns/MyCampaignsScreen";
import { CampaignDetailScreen } from "../screens/campaigns/CampaignDetailScreen";
import { CampaignModerationScreen } from "../screens/campaigns/CampaignModerationScreen";
import { CampaignPublicInfoScreen } from "../screens/campaigns/CampaignPublicInfoScreen";
import { CampaignModerationStatus } from "../services/graphql/generated";
import { fetchCampaignById } from "../services/graphql/campaigns";
import type { CampaignItem } from "../services/graphql/campaigns";
import { EdgeSwipeBack } from "../components/primitives/EdgeSwipeBack";

type US3Screen = "list" | "detail" | "public" | "moderation";

export interface US3NavigatorProps {
  currentAccountId: string | null;
  pendingCampaignId?: string | null;
  pendingCampaignModeration?: boolean;
  onConsumePendingCampaign?: () => void;
}

function buildDefaultCampaignDates() {
  const now = new Date();

  const startAt = new Date(now);
  startAt.setDate(startAt.getDate() + 4);
  startAt.setHours(8, 0, 0, 0);

  const airdropAt = new Date(now);
  airdropAt.setDate(airdropAt.getDate() + 14);
  airdropAt.setHours(8, 0, 0, 0);

  const endAt = new Date(now);
  endAt.setDate(endAt.getDate() + 24);
  endAt.setHours(8, 0, 0, 0);

  return {
    startAt: startAt.toISOString(),
    airdropAt: airdropAt.toISOString(),
    endAt: endAt.toISOString()
  };
}

export function US3Navigator({ currentAccountId, pendingCampaignId, pendingCampaignModeration = false, onConsumePendingCampaign }: US3NavigatorProps): React.JSX.Element {
  const [activeScreen, setActiveScreen] = useState<US3Screen>("list");
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignItem | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [moderationVisit, setModerationVisit] = useState(0);
  const [isNewCampaign, setIsNewCampaign] = useState(false);

  const defaultCampaignDates = useMemo(() => buildDefaultCampaignDates(), []);

  useEffect(() => {
    if (!pendingCampaignId) {
      return;
    }

    let cancelled = false;
    void fetchCampaignById(pendingCampaignId).then((campaign) => {
      if (cancelled || !campaign) {
        return;
      }
      setSelectedCampaign(campaign);
      if (pendingCampaignModeration) {
        // A notification can reopen the already-mounted screen, even for the same campaign.
        setModerationVisit((visit) => visit + 1);
      }
      setActiveScreen(pendingCampaignModeration ? "moderation" : "public");
      onConsumePendingCampaign?.();
    }).catch(() => {
      if (!cancelled) onConsumePendingCampaign?.();
    });

    return () => {
      cancelled = true;
    };
  }, [pendingCampaignId, pendingCampaignModeration, onConsumePendingCampaign]);

  if (activeScreen === "detail" && selectedCampaign) {
    const backToList = (): void => {
      setActiveScreen("list");
      setIsNewCampaign(false);
      setRefreshToken((prev) => prev + 1);
    };
    return (
      <EdgeSwipeBack onBack={backToList}>
      <CampaignDetailScreen
        campaign={selectedCampaign}
        creatorAccountId={currentAccountId}
        isNew={isNewCampaign}
        onBack={backToList}
        onSaved={() => {
          setActiveScreen("list");
          setIsNewCampaign(false);
          setRefreshToken((prev) => prev + 1);
        }}
      />
      </EdgeSwipeBack>
    );
  }

  if (activeScreen === "public" && selectedCampaign) {
    return (
      <CampaignPublicInfoScreen
        campaignId={selectedCampaign.id}
        currentAccountId={currentAccountId}
        onBack={() => {
          setActiveScreen("list");
          setSelectedCampaign(null);
        }}
      />
    );
  }

  if (activeScreen === "moderation" && selectedCampaign) {
    return (
      <CampaignModerationScreen
        key={`${selectedCampaign.id}:${moderationVisit}`}
        campaign={selectedCampaign}
        creatorAccountId={currentAccountId}
        onBack={() => {
          setActiveScreen("list");
          setSelectedCampaign(null);
          setRefreshToken((prev) => prev + 1);
        }}
      />
    );
  }

  return (
    <MyCampaignsScreen
      creatorAccountId={currentAccountId}
      refreshToken={refreshToken}
      onAddCampaign={() => {
        setIsNewCampaign(true);
        setSelectedCampaign({
          id: "new-campaign",
          title: "",
          theme: "",
          description: "",
          imageUrl: null,
          startAt: defaultCampaignDates.startAt,
          airdropAt: defaultCampaignDates.airdropAt,
          endAt: defaultCampaignDates.endAt,
          createdAt: new Date().toISOString(),
          creatorAccountId: currentAccountId,
          moderationStatus: CampaignModerationStatus.Pending,
          resourceCount: 0,
          needCount: 0,
          rewardsMultiplier: 5,
          airdropAmount: 3000
        });
        setActiveScreen("detail");
      }}
      onOpenCampaign={(campaign) => {
        setSelectedCampaign(campaign);
        setActiveScreen("public");
      }}
      onModerateCampaign={(campaign) => {
        setIsNewCampaign(false);
        setSelectedCampaign(campaign);
        setActiveScreen("moderation");
      }}
    />
  );
}
