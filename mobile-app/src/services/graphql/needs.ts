import { gql } from "@apollo/client";
import { Kind, type DocumentNode, type OperationDefinitionNode } from "graphql";
import { apolloClient } from "./client";
import { uploadListingImages } from "../images";
import { selectCampaignListingRelation, type CampaignListingRelation } from "./campaignListing";
import { requirePublicState } from "./publicDeletionState";
import {
  type CreateNeedInput,
  type Mutation,
  NeedClaimStatus,
  NeedIntensity,
  type Need as GeneratedNeed,
  type NeedPatch,
  type Query
} from "./generated";
import type { SearchNeedsQuery, SearchNeedsQueryVariables } from "./operations.generated";
import {
  CANCEL_NEED_CLAIM_MUTATION,
  CLAIM_NEED_MUTATION,
  CREATE_CAMPAIGN_NEED_MUTATION,
  CREATE_NEED_MUTATION,
  DECLINE_NEED_CLAIM_MUTATION,
  DELETE_NEED_BY_ID_MUTATION,
  MY_NEEDS_QUERY,
  NEED_BY_ID_QUERY,
  RECEIVED_NEED_CLAIMS_QUERY,
  SEARCH_NEEDS_QUERY,
  SENT_NEED_CLAIMS_QUERY,
  SETTLE_NEED_CLAIM_MUTATION,
  UPDATE_NEED_BY_ID_MUTATION
} from "./operations";

const DEFAULT_PAGE_SIZE = 50;

type Need = Omit<GeneratedNeed, "campaignNeedsByNeedId"> & {
  campaignNeedsByNeedId?: { nodes: CampaignListingRelation[] };
};

export interface SearchNeedsFilters {
  searchTerm: string;
  currentAccountId?: string | null;
  distanceKm: number | null;
  excludeUnlocated?: boolean;
  intensities?: NeedIntensity[];
  campaignIds?: string[];
  referenceLocation?: {
    latitude?: number;
    longitude?: number;
  } | null;
}

export interface NeedItem {
  id: string;
  title: string;
  description: string;
  imageUrls?: string[];
  location?: {
    label: string;
    latitude?: number;
    longitude?: number;
  } | null;
  proposedTokenAmount: number | null;
  intensity: NeedIntensity;
  distanceKm: number;
  located: boolean;
  objectRequired?: boolean;
  competenceRequired?: boolean;
  toolingRequired?: boolean;
  multiplePeopleRequired?: boolean;
  requiredCompetenceText?: string;
  requiredToolingText?: string;
  requiredPeopleCount?: number | null;
  campaignId?: string | null;
  campaignIds?: string[];
  campaignRelation?: CampaignListingRelation | null;
  expiresAt?: string | null;
  isActive?: boolean;
  createdAt: string | null;
  creatorAccountId: string | null;
  creatorDisplayName?: string | null;
  claimCount: number;
  isClaimedByCurrentAccount: boolean;
}

export interface NeedDetailItem extends NeedItem {
  creatorAccountId: string;
  creatorDisplayName: string;
  creatorAvatarUrl: string | null;
  ownClaim: {
    id: string;
    message: string | null;
    status: NeedClaimStatus;
  } | null;
}

export interface DeleteNeedResult {
  ok: boolean;
  deletedNeedId?: string | null;
}

export interface UpsertNeedInput {
  title: string;
  description: string;
  imageUrls: string[];
  location: {
    label: string;
    latitude?: number;
    longitude?: number;
  } | null;
  /** Preserve coordinates on an untouched, already locationless need. Update only. */
  preserveLocationCoordinates?: boolean;
  proposedTokenAmount: number | null;
  objectRequired: boolean;
  competenceRequired: boolean;
  toolingRequired: boolean;
  multiplePeopleRequired: boolean;
  requiredCompetenceText: string;
  requiredToolingText: string;
  requiredPeopleCount: number | null;
  campaignId: string | null;
  expiresAt: string | null;
}

export function getNeedIntensityForTokenAmount(tokenAmount: number): NeedIntensity {
  if (tokenAmount < 100) {
    return NeedIntensity.LegUp;
  }

  if (tokenAmount < 1000) {
    return NeedIntensity.Sharing;
  }

  if (tokenAmount < 5000) {
    return NeedIntensity.Commitment;
  }

  return NeedIntensity.RareContribution;
}

export interface NeedClaimItem {
  id: string;
  needId: string;
  needTitle: string;
  needImageUrl: string | null;
  message: string | null;
  conversationId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  status: NeedClaimStatus;
  claimerAccountId: string | null;
  claimerDisplayName: string | null;
  claimerAvatarUrl: string | null;
  ownerAccountId: string | null;
  ownerDisplayName: string | null;
  ownerAvatarUrl: string | null;
}

interface MyNeedsQueryResult {
  allNeeds: {
    nodes: Need[];
    pageInfo?: { hasNextPage: boolean; endCursor: string | null };
  } | null;
}

interface MyNeedsQueryVariables {
  creatorAccountId: string;
  first?: number;
  after?: string | null;
}

interface CreateNeedMutationResult {
  createNeed: Pick<Mutation, "createNeed">["createNeed"];
}

interface UpdateNeedByIdMutationResult {
  updateNeedById: { need: Need | null } | null;
}

interface DeleteNeedByIdMutationResult {
  updateNeedById: { need: { id: string; isActive: boolean } | null } | null;
}

interface ClaimNeedMutationResult {
  claimNeed: Pick<Mutation, "claimNeed">["claimNeed"];
}

interface NeedClaimsQueryResult {
  allNeedClaims: {
    nodes: Array<NonNullable<Query["allNeedClaims"]>["nodes"][number]>;
  } | null;
}

interface ReceivedNeedClaimsQueryResult {
  allNeeds: {
    nodes: Array<{
      id: string;
      title: string;
      imageUrls?: Array<string | null> | null;
      needClaimsByNeedId: {
        nodes: Array<{
          id: string;
          needId: string;
          claimerAccountId: string;
          message?: string | null;
          claimConversationsByNeedClaimId?: {
            nodes: Array<{ id: string } | null>;
          } | null;
          status: NeedClaimStatus;
          createdAt: string;
          updatedAt?: string | null;
          accountByClaimerAccountId?: {
            displayName?: string | null;
            avatarUrl?: string | null;
          } | null;
        }>;
      } | null;
    }>;
  } | null;
}

interface SettleNeedClaimMutationResult {
  settleNeedClaim: Pick<Mutation, "settleNeedClaim">["settleNeedClaim"];
}

interface DeclineNeedClaimMutationResult {
  declineNeedClaim: Pick<Mutation, "declineNeedClaim">["declineNeedClaim"];
}

interface CancelNeedClaimMutationResult {
  cancelNeedClaim: Pick<Mutation, "cancelNeedClaim">["cancelNeedClaim"];
}

interface NeedClaimsQueryVariables {
  condition: {
    claimerAccountId?: string;
  };
  first?: number;
  after?: string | null;
}

interface ReceivedNeedClaimsQueryVariables {
  creatorAccountId: string;
  first?: number;
  after?: string | null;
}

function parseTokenAmount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function parseBigFloat(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function toSafeImageUrls(imageUrls: Array<string | null | undefined> | null | undefined): string[] {
  return (imageUrls ?? []).filter((value): value is string => typeof value === "string" && value.length > 0);
}

const EARTH_RADIUS_KM = 6371;

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

export function calculateDistanceKm(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number }
): number {
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);

  const haversine =
    Math.sin(latitudeDelta / 2) * Math.sin(latitudeDelta / 2) +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) * Math.sin(longitudeDelta / 2);

  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function normalizeNeed(
  node: Need,
  currentAccountId: string | null,
  referenceLocation: { latitude?: number; longitude?: number } | null = null
): NeedItem | null {
  if (!node.id || !node.title) {
    return null;
  }

  const activeClaims = (node.needClaimsByNeedId?.nodes ?? []).filter(
    (claim) => claim.status === NeedClaimStatus.Open || claim.status === NeedClaimStatus.Settled
  );

  const latitude = parseBigFloat(node.latitude);
  const longitude = parseBigFloat(node.longitude);
  const located = latitude !== null && longitude !== null;
  const distanceKm =
    located && referenceLocation?.latitude !== undefined && referenceLocation.longitude !== undefined
      ? calculateDistanceKm(
          { latitude, longitude },
          { latitude: referenceLocation.latitude, longitude: referenceLocation.longitude }
        )
      : Number.POSITIVE_INFINITY;

  return {
    id: String(node.id),
    title: node.title,
    description: node.description ?? "",
    imageUrls: toSafeImageUrls(node.imageUrls),
    location: (() => {
      if (!(typeof node.location === "string" && node.location.trim().length > 0)) {
        return null;
      }

      const nextLocation: {
        label: string;
        latitude?: number;
        longitude?: number;
      } = {
        label: node.location
      };

      if (latitude !== null) {
        nextLocation.latitude = latitude;
      }

      if (longitude !== null) {
        nextLocation.longitude = longitude;
      }

      return nextLocation;
    })(),
    proposedTokenAmount: node.proposedTopesAmount == null ? null : parseTokenAmount(node.proposedTopesAmount),
    intensity: node.intensity ?? NeedIntensity.Sharing,
    distanceKm,
    located,
    objectRequired: node.objectRequired ?? true,
    competenceRequired: node.competenceRequired ?? false,
    toolingRequired: node.toolingRequired ?? false,
    multiplePeopleRequired: node.multiplePeopleRequired ?? false,
    requiredCompetenceText: node.requiredCompetenceText ?? "",
    requiredToolingText: node.requiredToolingText ?? "",
    requiredPeopleCount: typeof node.requiredPeopleCount === "number" ? node.requiredPeopleCount : null,
    campaignId: selectCampaignListingRelation(node.campaignNeedsByNeedId?.nodes ?? [])?.campaignId ?? null,
    campaignRelation: selectCampaignListingRelation(node.campaignNeedsByNeedId?.nodes ?? []),
    expiresAt: typeof node.expiresAt === "string" ? node.expiresAt : null,
    ...(typeof node.isActive === "boolean" ? { isActive: node.isActive } : {}),
    createdAt: typeof node.createdAt === "string" ? node.createdAt : null,
    creatorAccountId: typeof node.creatorAccountId === "string" ? node.creatorAccountId : null,
    creatorDisplayName: node.accountByCreatorAccountId?.displayName ?? null,
    claimCount: activeClaims.length,
    isClaimedByCurrentAccount:
      currentAccountId !== null &&
      activeClaims.some((claim) => claim.claimerAccountId === currentAccountId)
  };
}

export interface ClaimedNeedRecord {
  id: string;
  needId: string;
  status: NeedClaimStatus;
  claimerAccountId: string | null;
}

interface MinimalNeedClaimPayload {
  needClaim?: {
    id?: unknown;
    needId?: unknown;
    status?: NeedClaimStatus | null;
    claimerAccountId?: unknown;
    [key: string]: unknown;
  } | null;
  [key: string]: unknown;
}

export function normalizeNeedClaimPayload(
  payload: MinimalNeedClaimPayload | null | undefined
): ClaimedNeedRecord | null {
  const needClaim = payload?.needClaim;

  if (!needClaim?.id || !needClaim.needId || !needClaim.status) {
    return null;
  }

  return {
    id: String(needClaim.id),
    needId: String(needClaim.needId),
    status: needClaim.status,
    claimerAccountId: typeof needClaim.claimerAccountId === "string" ? needClaim.claimerAccountId : null
  };
}

export async function fetchSearchNeeds(filters: SearchNeedsFilters): Promise<NeedItem[]> {
  const latitude = filters.referenceLocation?.latitude;
  const longitude = filters.referenceLocation?.longitude;
  const hasCoordinates = typeof latitude === "number" && Number.isFinite(latitude) &&
    typeof longitude === "number" && Number.isFinite(longitude);
  const variables: SearchNeedsQueryVariables = {
    latitude: hasCoordinates ? latitude : null,
    longitude: hasCoordinates ? longitude : null,
    searchText: filters.searchTerm.trim() || null,
    maxDistanceKm: filters.distanceKm,
    excludeUnlocated: filters.excludeUnlocated ?? false,
    intensities: filters.intensities?.length ? filters.intensities : null,
    campaignIds: filters.campaignIds?.length ? filters.campaignIds : null,
    viewerId: filters.currentAccountId ?? null,
    includeClaims: Boolean(filters.currentAccountId)
  };

  const { data } = await apolloClient.query<SearchNeedsQuery, SearchNeedsQueryVariables>({
    query: SEARCH_NEEDS_QUERY,
    variables,
    fetchPolicy: "no-cache"
  });

  const campaignIdsByNeedId = new Map<string, string[]>();
  for (const link of data?.publicCampaignNeedLinks?.nodes ?? []) {
    if (typeof link.needId === "string" && typeof link.campaignId === "string") {
      const ids = campaignIdsByNeedId.get(link.needId) ?? [];
      if (!ids.includes(link.campaignId)) ids.push(link.campaignId);
      campaignIdsByNeedId.set(link.needId, ids);
    }
  }
  const claimedNeedIds = new Set((data?.allNeedClaims?.nodes ?? [])
    .filter((claim) => claim.status === NeedClaimStatus.Open || claim.status === NeedClaimStatus.Settled)
    .map((claim) => claim.needId));

  return (data?.searchNeeds?.nodes ?? []).flatMap((node): NeedItem[] => {
    if (typeof node.id !== "string" || !node.title) return [];
    const nodeLatitude = parseBigFloat(node.latitude);
    const nodeLongitude = parseBigFloat(node.longitude);
    const queryLatitude = parseBigFloat(node.queryLatitude);
    const queryLongitude = parseBigFloat(node.queryLongitude);
    const located = nodeLatitude !== null && nodeLongitude !== null;
    const campaignIds = campaignIdsByNeedId.get(node.id) ?? [];
    return [{
      id: node.id,
      title: node.title,
      description: node.description ?? "",
      imageUrls: toSafeImageUrls(node.imageUrls),
      location: node.location ? {
        label: node.location,
        ...(nodeLatitude !== null ? { latitude: nodeLatitude } : {}),
        ...(nodeLongitude !== null ? { longitude: nodeLongitude } : {})
      } : null,
      proposedTokenAmount: node.proposedTopesAmount == null ? null : parseTokenAmount(node.proposedTopesAmount),
      intensity: Object.values(NeedIntensity).find((value) => value === node.intensity) ?? NeedIntensity.Sharing,
      distanceKm: located && queryLatitude !== null && queryLongitude !== null
        ? calculateDistanceKm({ latitude: nodeLatitude, longitude: nodeLongitude },
          { latitude: queryLatitude, longitude: queryLongitude })
        : Number.POSITIVE_INFINITY,
      located,
      objectRequired: node.objectRequired ?? true,
      competenceRequired: node.competenceRequired ?? false,
      toolingRequired: node.toolingRequired ?? false,
      multiplePeopleRequired: node.multiplePeopleRequired ?? false,
      requiredCompetenceText: node.requiredCompetenceText ?? "",
      requiredToolingText: node.requiredToolingText ?? "",
      requiredPeopleCount: node.requiredPeopleCount,
      campaignId: campaignIds[0] ?? null,
      campaignIds,
      expiresAt: typeof node.expiresAt === "string" ? node.expiresAt : null,
      createdAt: typeof node.createdAt === "string" ? node.createdAt : null,
      creatorAccountId: typeof node.creatorAccountId === "string" ? node.creatorAccountId : null,
      creatorDisplayName: node.creatorDisplayName,
      // The public search does not expose a count of other people's claims.
      claimCount: 0,
      isClaimedByCurrentAccount: claimedNeedIds.has(node.id)
    }];
  });
}

// Keep the state field statically visible to codegen, and reuse the editor's
// detail selection without maintaining a second copy of its fields.
const PUBLIC_NEED_STATE_QUERY = gql`
  query PublicNeedState($id: UUID!) {
    publicListingState(pKind: "need", pId: $id)
  }
`;

const needDetailOperation = NEED_BY_ID_QUERY.definitions.find(
  (definition): definition is OperationDefinitionNode => definition.kind === Kind.OPERATION_DEFINITION
)!;
const needStateOperation = PUBLIC_NEED_STATE_QUERY.definitions.find(
  (definition): definition is OperationDefinitionNode => definition.kind === Kind.OPERATION_DEFINITION
)!;
const PUBLIC_NEED_WITH_STATE_QUERY: DocumentNode = {
  ...NEED_BY_ID_QUERY,
  definitions: NEED_BY_ID_QUERY.definitions.map((definition) => definition === needDetailOperation
    ? {
        ...needDetailOperation,
        name: { kind: Kind.NAME, value: "PublicNeedWithState" },
        selectionSet: {
          ...needDetailOperation.selectionSet,
          selections: [...needStateOperation.selectionSet.selections, ...needDetailOperation.selectionSet.selections]
        }
      }
    : definition)
};

export async function fetchNeedById(needId: string, currentAccountId: string | null = null): Promise<NeedDetailItem | null> {
  const { data } = await apolloClient.query<{ publicListingState: string | null; needById: Need | null }, { id: string }>({
    query: PUBLIC_NEED_WITH_STATE_QUERY,
    variables: { id: needId },
    fetchPolicy: "no-cache",
    context: { queryDeduplication: false }
  });

  const state = requirePublicState(data?.publicListingState);
  const need = data?.needById;
  if (!need || need.id !== needId || state === "UNAVAILABLE" ||
      (state === "ACTIVE" && need.isActive !== true) ||
      (state === "DELETED" && (need.isActive !== false || !currentAccountId || need.creatorAccountId !== currentAccountId))) {
    return null;
  }

  const normalizedNeed = normalizeNeed(need as Need, currentAccountId);
  if (!normalizedNeed?.creatorAccountId) {
    return null;
  }

  return {
    ...normalizedNeed,
    creatorAccountId: normalizedNeed.creatorAccountId,
    creatorDisplayName: normalizedNeed.creatorDisplayName?.trim() || "Unknown account",
    creatorAvatarUrl: typeof need.accountByCreatorAccountId?.avatarUrl === "string"
      ? need.accountByCreatorAccountId.avatarUrl
      : null,
    ownClaim: currentAccountId
      ? (need.needClaimsByNeedId?.nodes ?? []).flatMap((claim) => (
          claim.claimerAccountId === currentAccountId && claim.id
            ? [{
                id: String(claim.id),
                message: typeof claim.message === "string" ? claim.message : null,
                status: claim.status
              }]
            : []
        ))[0] ?? null
      : null
  };
}

/** Full owner editor model, independent of the bounded owner list. */
export async function fetchNeedForEdit(needId: string, creatorAccountId: string): Promise<NeedItem | null> {
  const { data } = await apolloClient.query<{ needById: Need | null }, { id: string }>({
    query: NEED_BY_ID_QUERY,
    variables: { id: needId },
    fetchPolicy: "network-only"
  });
  const need = data?.needById;
  if (!need || need.id !== needId || need.creatorAccountId !== creatorAccountId) return null;
  return normalizeNeed(need, creatorAccountId);
}

export async function fetchMyNeeds(creatorAccountId: string): Promise<NeedItem[]> {
  const nodes: Need[] = [];
  let after: string | null = null;
  const cursors = new Set<string>();
  do {
    const { data }: { data: MyNeedsQueryResult | undefined } = await apolloClient.query<MyNeedsQueryResult, MyNeedsQueryVariables>({
      query: MY_NEEDS_QUERY,
      variables: { creatorAccountId, first: DEFAULT_PAGE_SIZE, after },
      fetchPolicy: "network-only"
    });
    nodes.push(...(data?.allNeeds?.nodes ?? []));
    const page: { hasNextPage: boolean; endCursor: string | null } | undefined = data?.allNeeds?.pageInfo;
    if (!page?.hasNextPage) break;
    if (!page.endCursor || cursors.has(page.endCursor)) throw new Error("Invalid needs page cursor");
    after = page.endCursor;
    cursors.add(after);
  } while (true);

  return nodes
    .map((need) => normalizeNeed(need, creatorAccountId))
    .filter((need): need is NeedItem => need !== null)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function createNeedForAccount(creatorAccountId: string, input: UpsertNeedInput): Promise<NeedItem | null> {
  const proposedTokenAmount = input.proposedTokenAmount === null ? null : Math.max(0, Math.round(input.proposedTokenAmount));
  const imageUrls = await uploadListingImages(input.imageUrls);
  const optionalCreateInput: Partial<CreateNeedInput> = {
    ...(input.description.trim() ? { description: input.description.trim() } : {}),
    ...(imageUrls.length > 0 ? { imageUrls } : {}),
    ...(input.location?.label?.trim() ? { location: input.location.label.trim() } : {}),
    ...(input.location?.latitude !== undefined ? { latitude: input.location.latitude } : {}),
    ...(input.location?.longitude !== undefined ? { longitude: input.location.longitude } : {}),
    ...(input.requiredCompetenceText.trim() ? { requiredCompetenceText: input.requiredCompetenceText.trim() } : {}),
    ...(input.requiredToolingText.trim() ? { requiredToolingText: input.requiredToolingText.trim() } : {}),
    ...(input.requiredPeopleCount !== null ? { requiredPeopleCount: input.requiredPeopleCount } : {}),
    ...(input.campaignId ? { campaignId: input.campaignId } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {})
  };

  const variables: { input: CreateNeedInput } = {
    input: {
      title: input.title.trim(),
      proposedTopesAmount: proposedTokenAmount,
      intensity: getNeedIntensityForTokenAmount(proposedTokenAmount ?? 0),
      objectRequired: input.objectRequired,
      competenceRequired: input.competenceRequired,
      toolingRequired: input.toolingRequired,
      multiplePeopleRequired: input.multiplePeopleRequired,
      ...optionalCreateInput
    }
  };

  const { data } = await apolloClient.mutate<CreateNeedMutationResult, { input: CreateNeedInput }>({
    mutation: CREATE_NEED_MUTATION,
    variables
  });

  const createdNeedId = data?.createNeed?.need?.id;
  if (!createdNeedId) {
    return null;
  }

  const allNeeds = await fetchMyNeeds(creatorAccountId);
  return allNeeds.find((need) => need.id === String(createdNeedId)) ?? null;
}

export async function updateNeedById(needId: string, input: UpsertNeedInput): Promise<NeedItem | null> {
  const proposedTokenAmount = input.proposedTokenAmount === null ? null : Math.max(0, Math.round(input.proposedTokenAmount));
  const imageUrls = await uploadListingImages(input.imageUrls);
  const locationLabel = input.location?.label?.trim();
  const optionalNeedPatch: Partial<NeedPatch> = {
    description: input.description.trim(),
    imageUrls,
    ...(locationLabel
      ? {
          location: locationLabel,
          ...(input.location?.latitude !== undefined ? { latitude: input.location.latitude } : {}),
          ...(input.location?.longitude !== undefined ? { longitude: input.location.longitude } : {})
        }
      : {
          location: null,
          ...(input.preserveLocationCoordinates ? {} : { latitude: null, longitude: null })
        }),
    ...(input.requiredCompetenceText.trim() ? { requiredCompetenceText: input.requiredCompetenceText.trim() } : {}),
    ...(input.requiredToolingText.trim() ? { requiredToolingText: input.requiredToolingText.trim() } : {}),
    ...(input.requiredPeopleCount !== null ? { requiredPeopleCount: input.requiredPeopleCount } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {})
  };

  const variables: { id: string; needPatch: NeedPatch } = {
    id: needId,
    needPatch: {
      title: input.title.trim(),
      proposedTopesAmount: proposedTokenAmount,
      intensity: getNeedIntensityForTokenAmount(proposedTokenAmount ?? 0),
      objectRequired: input.objectRequired,
      competenceRequired: input.competenceRequired,
      toolingRequired: input.toolingRequired,
      multiplePeopleRequired: input.multiplePeopleRequired,
      ...optionalNeedPatch
    }
  };

  const { data } = await apolloClient.mutate<UpdateNeedByIdMutationResult, { id: string; needPatch: NeedPatch }>({
    mutation: UPDATE_NEED_BY_ID_MUTATION,
    variables
  });

  const updatedNeed = data?.updateNeedById?.need;
  if (!updatedNeed?.id) {
    return null;
  }

  const previousRelation = selectCampaignListingRelation(updatedNeed.campaignNeedsByNeedId?.nodes ?? []);
  let campaignRelation = previousRelation;
  if (input.campaignId && previousRelation?.campaignId !== input.campaignId) {
    campaignRelation = await resubmitNeedToCampaign(needId, input.campaignId);
  }

  const normalizedNeed = normalizeNeed(updatedNeed as Need, null);
  return normalizedNeed ? { ...normalizedNeed, campaignId: campaignRelation?.campaignId ?? null, campaignRelation } : null;
}

/** Explicit action only: editing a rejected listing never resubmits it. */
export async function resubmitNeedToCampaign(needId: string, campaignId: string): Promise<CampaignListingRelation> {
  const { data } = await apolloClient.mutate<{
    linkCampaignNeed: { campaignNeed: CampaignListingRelation | null } | null;
  }>({ mutation: CREATE_CAMPAIGN_NEED_MUTATION, variables: { campaignId, needId } });
  const relation = data?.linkCampaignNeed?.campaignNeed;
  if (!relation) throw new Error("Campaign need submission failed");
  return relation;
}

export async function deleteNeedById(needId: string): Promise<DeleteNeedResult> {
  const { data } = await apolloClient.mutate<DeleteNeedByIdMutationResult, { id: string }>({
    mutation: DELETE_NEED_BY_ID_MUTATION,
    variables: { id: needId }
  });

  const deletedNeed = data?.updateNeedById?.need;

  return {
    ok: Boolean(deletedNeed && deletedNeed.id === needId && deletedNeed.isActive === false),
    deletedNeedId: deletedNeed?.id ?? null
  };
}

export async function claimNeedById(needId: string, message: string | null = null): Promise<ClaimedNeedRecord | null> {
  const { data } = await apolloClient.mutate<
    ClaimNeedMutationResult,
    { input: { needId: string; message?: string } }
  >({
    mutation: CLAIM_NEED_MUTATION,
    variables: {
      input: {
        needId,
        ...(message ? { message: message.trim() } : {})
      }
    }
  });

  return normalizeNeedClaimPayload(data?.claimNeed);
}

function firstImageUrl(imageUrls: Array<string | null | undefined> | null | undefined): string | null {
  return (imageUrls ?? []).find((value): value is string => typeof value === "string" && value.length > 0) ?? null;
}

function normalizeNeedClaim(
  node: NonNullable<NonNullable<NeedClaimsQueryResult["allNeedClaims"]>["nodes"][number]>
): NeedClaimItem | null {
  if (!node.id || !node.needId) {
    return null;
  }

  const conversationId = node.claimConversationsByNeedClaimId?.nodes[0]?.id;

  return {
    id: String(node.id),
    needId: String(node.needId),
    needTitle: node.needByNeedId?.title ?? "",
    needImageUrl: firstImageUrl(node.needByNeedId?.imageUrls),
    message: typeof node.message === "string" ? node.message : null,
    conversationId: typeof conversationId === "string" ? conversationId : null,
    createdAt: typeof node.createdAt === "string" ? node.createdAt : null,
    updatedAt: typeof node.updatedAt === "string" ? node.updatedAt : null,
    status: node.status,
    claimerAccountId: typeof node.claimerAccountId === "string" ? node.claimerAccountId : null,
    claimerDisplayName: null,
    claimerAvatarUrl: null,
    ownerAccountId: typeof node.needByNeedId?.creatorAccountId === "string" ? node.needByNeedId.creatorAccountId : null,
    ownerDisplayName: node.needByNeedId?.accountByCreatorAccountId?.displayName ?? null,
    ownerAvatarUrl: node.needByNeedId?.accountByCreatorAccountId?.avatarUrl ?? null
  };
}

export async function fetchNeedClaimsForAccount(input: {
  accountId: string;
  direction: "sent" | "received";
}): Promise<NeedClaimItem[]> {
  const sentVariables: NeedClaimsQueryVariables = {
    condition: { claimerAccountId: input.accountId },
    first: DEFAULT_PAGE_SIZE
  };

  if (input.direction === "sent") {
    const { data } = await apolloClient.query<NeedClaimsQueryResult, NeedClaimsQueryVariables>({
      query: SENT_NEED_CLAIMS_QUERY,
      variables: sentVariables,
      fetchPolicy: "network-only"
    });

    return (data?.allNeedClaims?.nodes ?? [])
      .map((claim) => normalizeNeedClaim(claim))
      .filter((claim): claim is NeedClaimItem => claim !== null)
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  }

  const receivedVariables: ReceivedNeedClaimsQueryVariables = {
    creatorAccountId: input.accountId,
    first: DEFAULT_PAGE_SIZE
  };

  const { data } = await apolloClient.query<ReceivedNeedClaimsQueryResult, ReceivedNeedClaimsQueryVariables>({
    query: RECEIVED_NEED_CLAIMS_QUERY,
    variables: receivedVariables,
    fetchPolicy: "network-only"
  });

  const flattened = (data?.allNeeds?.nodes ?? []).flatMap((need) =>
    (need.needClaimsByNeedId?.nodes ?? []).map((claim) => ({
      id: String(claim.id),
      needId: String(claim.needId),
      needTitle: need.title,
      needImageUrl: firstImageUrl(need.imageUrls),
      message: typeof claim.message === "string" ? claim.message : null,
      conversationId: claim.claimConversationsByNeedClaimId?.nodes[0]?.id ?? null,
      createdAt: claim.createdAt,
      updatedAt: typeof claim.updatedAt === "string" ? claim.updatedAt : null,
      status: claim.status,
      claimerAccountId: claim.claimerAccountId,
      claimerDisplayName: claim.accountByClaimerAccountId?.displayName ?? null,
      claimerAvatarUrl: claim.accountByClaimerAccountId?.avatarUrl ?? null,
      ownerAccountId: input.accountId,
      ownerDisplayName: null,
      ownerAvatarUrl: null
    }))
  );

  return flattened.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function settleNeedClaim(needClaimId: string): Promise<void> {
  await apolloClient.mutate<SettleNeedClaimMutationResult, { input: { needClaimId: string } }>({
    mutation: SETTLE_NEED_CLAIM_MUTATION,
    variables: { input: { needClaimId } }
  });
}

export async function declineNeedClaim(needClaimId: string): Promise<void> {
  await apolloClient.mutate<DeclineNeedClaimMutationResult, { input: { needClaimId: string } }>({
    mutation: DECLINE_NEED_CLAIM_MUTATION,
    variables: { input: { needClaimId } }
  });
}

export async function cancelNeedClaim(needClaimId: string): Promise<void> {
  await apolloClient.mutate<CancelNeedClaimMutationResult, { input: { needClaimId: string } }>({
    mutation: CANCEL_NEED_CLAIM_MUTATION,
    variables: { input: { needClaimId } }
  });
}
