import { gql } from "@apollo/client";
import { apolloClient } from "./client";
import { requirePublicState, type PublicState } from "./publicDeletionState";
import { uploadListingImages } from "../images";
import { selectCampaignListingRelation, type CampaignListingRelation } from "./campaignListing";
import {
  type CreateResourceInput,
  type Mutation,
  NeedIntensity,
  type Query,
  TriStateFilter,
  type QuerySearchResourcesArgs,
  type Resource as GeneratedResource,
  type ResourcePatch,
  type SearchResourcesRecord
} from "./generated";
import {
  CREATE_CAMPAIGN_RESOURCE_MUTATION,
  CREATE_RESOURCE_CATEGORY_ASSIGNMENT_MUTATION,
  CREATE_RESOURCE_MUTATION,
  DELETE_RESOURCE_CATEGORY_ASSIGNMENT_MUTATION,
  DELETE_RESOURCE_BY_ID_MUTATION,
  MY_RESOURCES_QUERY,
  RESOURCE_BY_ID_QUERY,
  RESOURCE_CATEGORIES_QUERY,
  SEARCH_RESOURCES_QUERY,
  UPDATE_RESOURCE_BY_ID_MUTATION
} from "./operations";

export interface DeleteResourceResult {
  ok: boolean;
  deletedResourceId?: string | null;
}

const DEFAULT_PAGE_SIZE = 50;
const FALLBACK_DISTANCE_KM = 999;

type Resource = Omit<GeneratedResource, "campaignResourcesByResourceId"> & {
  campaignResourcesByResourceId?: { nodes: CampaignListingRelation[] };
};

interface MyResourcesQueryResult {
  allResources: {
    nodes: Resource[];
    pageInfo?: { hasNextPage: boolean; endCursor: string | null };
  } | null;
}

interface MyResourcesQueryVariables {
  creatorAccountId: string;
  first?: number;
  after?: string | null;
}

interface CreateResourceMutationResult {
  createResource: Pick<Mutation, "createResource">["createResource"];
}

interface UpdateResourceByIdMutationResult {
  updateResourceById: { resource: Resource | null } | null;
}

interface DeleteResourceByIdMutationResult {
  updateResourceById: { resource: { id: string; isActive: boolean } | null } | null;
}

interface DeleteResourceByIdMutationVariables {
  id: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuidLike(value: string | null | undefined): boolean {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

function resolveCreatorDisplayName(
  account: { displayName?: string | null; externalSubject?: string | null } | null | undefined,
  creatorAccountId: string
): string {
  const displayName = account?.displayName?.trim();
  if (displayName && !isUuidLike(displayName)) {
    return displayName;
  }

  const externalSubject = account?.externalSubject?.trim();
  if (externalSubject && !isUuidLike(externalSubject)) {
    return externalSubject;
  }

  return creatorAccountId && !isUuidLike(creatorAccountId) ? creatorAccountId : "Unknown account";
}

export interface SearchResourcesFilters {
  searchTerm: string;
  categoryCodes?: number[];
  campaignIds?: string[];
  hasReferenceLocation: boolean;
  referenceLocation?: { latitude: number; longitude: number } | null;
  distanceKm: number;
  excludeUnlocated?: boolean;
  natureOptions: {
    isProduct: boolean;
    isService: boolean;
  };
  transportOptions: {
    canBeTakenAway: boolean;
    canBeDelivered: boolean;
  };
  exchangeOptions: {
    canBeExchanged: boolean;
    canBeGifted: boolean;
  };
}

export interface MyResourceItem {
  id: string;
  title: string;
  description: string;
  defaultTokenAmount: number | null;
  imageUrls: string[];
  isActive: boolean;
  isProduct: boolean;
  isService: boolean;
  canBeTakenAway: boolean;
  canBeDelivered: boolean;
  canBeExchanged: boolean;
  canBeGifted: boolean;
  location: {
    label: string;
    latitude?: number;
    longitude?: number;
  } | null;
  expiresAt: string | null;
  updatedAt: string | null;
  categoryCodes: number[];
  campaignId?: string | null;
  campaignRelation?: CampaignListingRelation | null;
}

export interface ResourceCategoryItem {
  code: number;
  label: string;
  labelFr: string;
}

export interface FetchMyResourcesFilters {
  creatorAccountId: string;
}

export interface UpsertResourceInput {
  title: string;
  description: string;
  defaultTokenAmount: number | null;
  imageUrls: string[];
  expiresAt: string | null;
  isProduct: boolean;
  isService: boolean;
  canBeTakenAway: boolean;
  canBeDelivered: boolean;
  canBeExchanged: boolean;
  canBeGifted: boolean;
  location: {
    label: string;
    latitude?: number;
    longitude?: number;
  } | null;
  categoryCodes: number[];
  campaignId: string | null;
}

export function getResourceIntensityForTokenAmount(tokenAmount: number): NeedIntensity {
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

export interface SearchResourceResultItem {
  id: string;
  title: string;
  description: string;
  createdAt: string | null;
  creatorAccountId: string | null;
  creatorDisplayName: string | null;
  category: string;
  distanceKm: number;
  type: "product" | "service";
  canBeTakenAway: boolean;
  canBeDelivered: boolean;
  canBeExchanged: boolean;
  canBeGifted: boolean;
  located: boolean;
  campaignIds: string[];
  imageUrls: string[];
}

export interface ResourceDetailItem {
  id: string;
  title: string;
  description: string;
  creatorAccountId: string;
  creatorDisplayName: string;
  creatorAvatarUrl: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  isProduct: boolean;
  isService: boolean;
  canBeTakenAway: boolean;
  canBeDelivered: boolean;
  canBeExchanged: boolean;
  canBeGifted: boolean;
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  defaultTokenAmount: number | null;
  categoryLabels: string[];
  imageUrls: string[];
}

function toSafeImageUrls(imageUrls: Array<string | null | undefined> | null | undefined): string[] {
  return (imageUrls ?? []).filter((value): value is string => typeof value === "string" && value.length > 0);
}

function toMyResourceItem(resource: Resource): MyResourceItem | null {
  if (!resource.id || !resource.title) {
    return null;
  }

  return {
    id: String(resource.id),
    title: resource.title,
    description: resource.description ?? "",
    defaultTokenAmount: typeof resource.defaultTokenAmount === "number" ? resource.defaultTokenAmount : null,
    imageUrls: toSafeImageUrls(resource.imageUrls),
    isActive: resource.isActive ?? true,
    isProduct: resource.isProduct ?? true,
    isService: resource.isService ?? false,
    canBeTakenAway: resource.canBeTakenAway ?? false,
    canBeDelivered: resource.canBeDelivered ?? false,
    canBeExchanged: resource.canBeExchanged ?? false,
    canBeGifted: resource.canBeGiven ?? false,
    location: (() => {
      if (!(typeof resource.location === "string" && resource.location.trim().length > 0)) {
        return null;
      }

      const latitude = parseBigFloat(resource.latitude);
      const longitude = parseBigFloat(resource.longitude);
      const nextLocation: { label: string; latitude?: number; longitude?: number } = {
        label: resource.location
      };

      if (latitude !== null) {
        nextLocation.latitude = latitude;
      }

      if (longitude !== null) {
        nextLocation.longitude = longitude;
      }

      return nextLocation;
    })(),
    expiresAt: typeof resource.expiresAt === "string" ? resource.expiresAt : null,
    updatedAt: typeof resource.updatedAt === "string" ? resource.updatedAt : null,
    categoryCodes: resource.resourceCategoryAssignmentsByResourceId.nodes.map(
      (assignment) => assignment.categoryCode
    ),
    campaignId: selectCampaignListingRelation(resource.campaignResourcesByResourceId?.nodes ?? [])?.campaignId ?? null,
    campaignRelation: selectCampaignListingRelation(resource.campaignResourcesByResourceId?.nodes ?? [])
  };
}

export async function fetchResourceCategories(): Promise<ResourceCategoryItem[]> {
  const { data } = await apolloClient.query<Pick<Query, "allResourceCategories">>({
    query: RESOURCE_CATEGORIES_QUERY,
    fetchPolicy: "network-only"
  });

  return (data?.allResourceCategories?.nodes ?? []).map((category) => ({
    code: category.code,
    label: category.label,
    labelFr: category.labelFr
  }));
}

async function syncResourceCategories(
  resourceId: string,
  previousCategoryCodes: number[],
  nextCategoryCodes: number[]
): Promise<void> {
  const previousCodes = new Set(previousCategoryCodes);
  const nextCodes = new Set(nextCategoryCodes);
  const mutationVariables = (categoryCode: number): { resourceId: string; categoryCode: number } => ({
    resourceId,
    categoryCode
  });

  await Promise.all([
    ...nextCategoryCodes
      .filter((categoryCode) => !previousCodes.has(categoryCode))
      .map((categoryCode) =>
        apolloClient.mutate({
          mutation: CREATE_RESOURCE_CATEGORY_ASSIGNMENT_MUTATION,
          variables: mutationVariables(categoryCode)
        })
      ),
    ...previousCategoryCodes
      .filter((categoryCode) => !nextCodes.has(categoryCode))
      .map((categoryCode) =>
        apolloClient.mutate({
          mutation: DELETE_RESOURCE_CATEGORY_ASSIGNMENT_MUTATION,
          variables: mutationVariables(categoryCode)
        })
      )
  ]);
}

async function syncResourceCampaign(
  resourceId: string,
  previousCampaignId: string | null,
  nextCampaignId: string | null
): Promise<void> {
  if (previousCampaignId === nextCampaignId) {
    return;
  }

  if (nextCampaignId) {
    await resubmitResourceToCampaign(resourceId, nextCampaignId);
  }
}

/** Linking also performs explicit resubmission of a rejected composite relation. */
export async function resubmitResourceToCampaign(resourceId: string, campaignId: string): Promise<CampaignListingRelation> {
  const { data } = await apolloClient.mutate<{
    linkCampaignResource: { campaignResource: CampaignListingRelation | null } | null;
  }>({ mutation: CREATE_CAMPAIGN_RESOURCE_MUTATION, variables: { campaignId, resourceId } });
  const relation = data?.linkCampaignResource?.campaignResource;
  if (!relation) throw new Error("Campaign resource submission failed");
  return relation;
}

interface SearchResourcesQueryResult {
  searchResources: {
    nodes: SearchResourcesRecord[];
  } | null;
  publicCampaignResourceLinks: {
    nodes: Array<{ campaignId: string; resourceId: string }>;
  } | null;
}

function boolToTriState(value: boolean): TriStateFilter {
  return value ? TriStateFilter.Set : TriStateFilter.Neutral;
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

export function buildSearchResourcesVariables(filters: SearchResourcesFilters): QuerySearchResourcesArgs {
  const normalizedSearchTerm = filters.searchTerm.trim();

  const variables: QuerySearchResourcesArgs = {
    first: DEFAULT_PAGE_SIZE,
    favorLocalResources: filters.hasReferenceLocation,
    excludeUnlocated: filters.excludeUnlocated ?? false,
    isProduct: boolToTriState(filters.natureOptions.isProduct),
    isService: boolToTriState(filters.natureOptions.isService),
    canBeTakenAway: boolToTriState(filters.transportOptions.canBeTakenAway),
    canBeDelivered: boolToTriState(filters.transportOptions.canBeDelivered),
    canBeExchanged: boolToTriState(filters.exchangeOptions.canBeExchanged),
    canBeGiven: boolToTriState(filters.exchangeOptions.canBeGifted)
  };

  if (normalizedSearchTerm.length > 0) {
    variables.searchText = normalizedSearchTerm;
  }

  if (filters.categoryCodes?.length) {
    variables.categoryCodes = filters.categoryCodes;
  }

  if (filters.campaignIds?.length) {
    variables.campaignIds = filters.campaignIds;
  }

  if (filters.hasReferenceLocation) {
    variables.maxDistanceKm = filters.distanceKm;
    const location = filters.referenceLocation;
    if (location && Number.isFinite(location.latitude) && Math.abs(location.latitude) <= 90 &&
        Number.isFinite(location.longitude) && Math.abs(location.longitude) <= 180) {
      variables.latitude = location.latitude;
      variables.longitude = location.longitude;
    }
  }

  return variables;
}

export function normalizeSearchResource(
  node: SearchResourcesRecord,
  campaignIds: string[] = []
): SearchResourceResultItem | null {
  if (!node.id || !node.title) {
    return null;
  }

  const firstCategory = node.categoryLabels?.find((label): label is string => typeof label === "string" && label.length > 0);
  const located = parseBigFloat(node.latitude) !== null && parseBigFloat(node.longitude) !== null;
  const distanceKm = parseBigFloat(node.distanceKm) ?? FALLBACK_DISTANCE_KM;

  return {
    id: String(node.id),
    title: node.title,
    description: node.description ?? "",
    createdAt: typeof node.createdAt === "string" ? node.createdAt : null,
    creatorAccountId: typeof node.creatorAccountId === "string" ? node.creatorAccountId : null,
    creatorDisplayName: typeof node.creatorDisplayName === "string" ? node.creatorDisplayName : null,
    category: firstCategory ?? "Other",
    distanceKm,
    type: node.isService ? "service" : "product",
    canBeTakenAway: node.canBeTakenAway ?? false,
    canBeDelivered: node.canBeDelivered ?? false,
    canBeExchanged: node.canBeExchanged ?? false,
    canBeGifted: node.canBeGiven ?? false,
    located,
    campaignIds,
    imageUrls: (node.imageUrls ?? []).filter((value): value is string => typeof value === "string" && value.length > 0)
  };
}

type ResourceDetailNode = Pick<Resource, "id" | "title" | "description" | "creatorAccountId" | "createdAt" | "expiresAt" | "isActive" | "isProduct" | "isService" | "canBeTakenAway" | "canBeDelivered" | "canBeExchanged" | "canBeGiven" | "location" | "latitude" | "longitude" | "defaultTokenAmount" | "categoryLabels" | "imageUrls"> & {
  accountByCreatorAccountId: Pick<NonNullable<Resource["accountByCreatorAccountId"]>, "id" | "displayName" | "externalSubject" | "avatarUrl"> | null;
};

function normalizeResourceDetail(resource: ResourceDetailNode): ResourceDetailItem | null {
  if (!resource.id || !resource.title || !resource.creatorAccountId) {
    return null;
  }
  return {
    id: String(resource.id),
    title: resource.title,
    description: resource.description ?? "",
    creatorAccountId: String(resource.creatorAccountId),
    creatorDisplayName: resolveCreatorDisplayName(
      resource.accountByCreatorAccountId,
      String(resource.creatorAccountId)
    ),
    creatorAvatarUrl:
      typeof resource.accountByCreatorAccountId?.avatarUrl === "string"
        ? resource.accountByCreatorAccountId.avatarUrl
        : null,
    createdAt: typeof resource.createdAt === "string" ? resource.createdAt : null,
    expiresAt: typeof resource.expiresAt === "string" ? resource.expiresAt : null,
    isActive: resource.isActive ?? true,
    isProduct: resource.isProduct ?? false,
    isService: resource.isService ?? false,
    canBeTakenAway: resource.canBeTakenAway ?? false,
    canBeDelivered: resource.canBeDelivered ?? false,
    canBeExchanged: resource.canBeExchanged ?? false,
    canBeGifted: resource.canBeGiven ?? false,
    locationLabel: resource.location ?? "",
    latitude: parseBigFloat(resource.latitude),
    longitude: parseBigFloat(resource.longitude),
    defaultTokenAmount:
      typeof resource.defaultTokenAmount === "number" ? resource.defaultTokenAmount : null,
    categoryLabels: (resource.categoryLabels ?? []).filter(
      (categoryLabel): categoryLabel is string => typeof categoryLabel === "string" && categoryLabel.length > 0
    ),
    imageUrls: toSafeImageUrls(resource.imageUrls)
  };
}

export async function fetchResourceById(resourceId: string): Promise<ResourceDetailItem | null> {
  const { data } = await apolloClient.query<{ resourceById: Resource | null }, { id: string }>({
    query: RESOURCE_BY_ID_QUERY,
    variables: { id: resourceId },
    fetchPolicy: "network-only"
  });

  const resource = data?.resourceById;
  if (!resource) {
    return null;
  }

  return normalizeResourceDetail(resource as Resource);
}

const PUBLIC_RESOURCE_WITH_STATE_QUERY = gql`
  query PublicResourceWithState($id: UUID!) {
    publicListingState(pKind: "resource", pId: $id)
    resourceById(id: $id) {
      id title description creatorAccountId createdAt expiresAt isActive isProduct isService
      canBeTakenAway canBeDelivered canBeExchanged canBeGiven location latitude longitude
      defaultTokenAmount categoryLabels imageUrls
      accountByCreatorAccountId { id displayName externalSubject avatarUrl }
    }
  }
`;

export async function fetchPublicResourceWithState(resourceId: string, currentAccountId: string | null): Promise<{ state: PublicState; resource: ResourceDetailItem | null }> {
  const { data } = await apolloClient.query<{ publicListingState: string | null; resourceById: ResourceDetailNode | null }, { id: string }>({
    query: PUBLIC_RESOURCE_WITH_STATE_QUERY,
    variables: { id: resourceId },
    fetchPolicy: "no-cache",
    context: { queryDeduplication: false }
  });
  const state = requirePublicState(data?.publicListingState);
  const resource = data?.resourceById;
  const isOwner = Boolean(currentAccountId && resource?.creatorAccountId === currentAccountId);
  const visible = (state === "ACTIVE" && resource?.isActive === true) ||
    (state === "DELETED" && resource?.isActive === false && isOwner);
  return { state, resource: visible && resource && String(resource.id) === resourceId ? normalizeResourceDetail(resource) : null };
}

/** Full owner editor model, independent of list pagination and active filters. */
export async function fetchResourceForEdit(resourceId: string, creatorAccountId: string): Promise<MyResourceItem | null> {
  const { data } = await apolloClient.query<{ resourceById: Resource | null }, { id: string }>({
    query: RESOURCE_BY_ID_QUERY,
    variables: { id: resourceId },
    fetchPolicy: "network-only"
  });
  const resource = data?.resourceById;
  if (!resource || resource.id !== resourceId || resource.creatorAccountId !== creatorAccountId) return null;
  return toMyResourceItem(resource);
}

export async function fetchSearchResources(filters: SearchResourcesFilters): Promise<SearchResourceResultItem[]> {
  const variables = buildSearchResourcesVariables(filters);

  const { data } = await apolloClient.query<SearchResourcesQueryResult, QuerySearchResourcesArgs>({
    query: SEARCH_RESOURCES_QUERY,
    variables,
    fetchPolicy: "network-only"
  });

  const nodes = data?.searchResources?.nodes ?? [];
  const campaignIdsByResourceId = new Map<string, string[]>();

  for (const link of data?.publicCampaignResourceLinks?.nodes ?? []) {
    const resourceId = String(link.resourceId);
    campaignIdsByResourceId.set(resourceId, [
      ...(campaignIdsByResourceId.get(resourceId) ?? []),
      String(link.campaignId)
    ]);
  }

  return nodes
    .map((node) => normalizeSearchResource(node, campaignIdsByResourceId.get(String(node.id)) ?? []))
    .filter((node): node is SearchResourceResultItem => node !== null);
}

export async function fetchMyResources(filters: FetchMyResourcesFilters): Promise<MyResourceItem[]> {
  const nodes: Resource[] = [];
  let after: string | null = null;
  const cursors = new Set<string>();
  do {
    const { data }: { data: MyResourcesQueryResult | undefined } = await apolloClient.query<MyResourcesQueryResult, MyResourcesQueryVariables>({
      query: MY_RESOURCES_QUERY,
      variables: { creatorAccountId: filters.creatorAccountId, first: DEFAULT_PAGE_SIZE, after },
      fetchPolicy: "network-only"
    });
    nodes.push(...(data?.allResources?.nodes ?? []));
    const page: { hasNextPage: boolean; endCursor: string | null } | undefined = data?.allResources?.pageInfo;
    if (!page?.hasNextPage) break;
    if (!page.endCursor || cursors.has(page.endCursor)) throw new Error("Invalid resources page cursor");
    after = page.endCursor;
    cursors.add(after);
  } while (true);

  return nodes
    .map((resource) => toMyResourceItem(resource))
    .filter((resource): resource is MyResourceItem => resource !== null);
}

export async function createResourceForAccount(
  creatorAccountId: string,
  input: UpsertResourceInput
): Promise<MyResourceItem | null> {
  const defaultTokenAmount = input.defaultTokenAmount === null ? null : Math.max(0, Math.round(input.defaultTokenAmount));
  const imageUrls = await uploadListingImages(input.imageUrls);
  const variables: { input: CreateResourceInput } = {
    input: {
      resource: {
        creatorAccountId,
        title: input.title.trim(),
        description: input.description.trim(),
        defaultTokenAmount,
        imageUrls,
        ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
        intensity: getResourceIntensityForTokenAmount(defaultTokenAmount ?? 0),
        isProduct: input.isProduct,
        isService: input.isService,
        canBeTakenAway: input.canBeTakenAway,
        canBeDelivered: input.canBeDelivered,
        canBeExchanged: input.canBeExchanged,
        canBeGiven: input.canBeGifted,
        location: input.location?.label ?? null,
        latitude: input.location?.latitude,
        longitude: input.location?.longitude,
        isActive: true
      }
    }
  };

  const { data } = await apolloClient.mutate<CreateResourceMutationResult, { input: CreateResourceInput }>({
    mutation: CREATE_RESOURCE_MUTATION,
    variables
  });

  const createdId = data?.createResource?.resource?.id;
  if (!createdId) {
    return null;
  }

  await syncResourceCategories(String(createdId), [], input.categoryCodes);
  await syncResourceCampaign(String(createdId), null, input.campaignId);

  const items = await fetchMyResources({ creatorAccountId });
  return items.find((item) => item.id === String(createdId)) ?? null;
}

export async function updateResourceById(resourceId: string, input: UpsertResourceInput): Promise<MyResourceItem | null> {
  const defaultTokenAmount = input.defaultTokenAmount === null ? null : Math.max(0, Math.round(input.defaultTokenAmount));
  const imageUrls = await uploadListingImages(input.imageUrls);
  const variables: { id: string; resourcePatch: ResourcePatch } = {
    id: resourceId,
    resourcePatch: {
      title: input.title.trim(),
      description: input.description.trim(),
      defaultTokenAmount,
      imageUrls,
      expiresAt: input.expiresAt,
      intensity: getResourceIntensityForTokenAmount(defaultTokenAmount ?? 0),
      isProduct: input.isProduct,
      isService: input.isService,
      canBeTakenAway: input.canBeTakenAway,
      canBeDelivered: input.canBeDelivered,
      canBeExchanged: input.canBeExchanged,
      canBeGiven: input.canBeGifted,
      location: input.location?.label ?? null,
      latitude: input.location?.latitude,
      longitude: input.location?.longitude
    }
  };

  const { data } = await apolloClient.mutate<UpdateResourceByIdMutationResult, { id: string; resourcePatch: ResourcePatch }>({
    mutation: UPDATE_RESOURCE_BY_ID_MUTATION,
    variables
  });

  const previousCategoryCodes =
    data?.updateResourceById?.resource?.resourceCategoryAssignmentsByResourceId.nodes.map(
      (assignment) => assignment.categoryCode
    ) ?? [];
  const previousRelation = selectCampaignListingRelation(data?.updateResourceById?.resource?.campaignResourcesByResourceId?.nodes ?? []);
  await syncResourceCategories(resourceId, previousCategoryCodes, input.categoryCodes);
  let campaignRelation = previousRelation;
  if (input.campaignId && previousRelation?.campaignId !== input.campaignId) {
    campaignRelation = await resubmitResourceToCampaign(resourceId, input.campaignId);
  }

  const updatedResource = toMyResourceItem(data?.updateResourceById?.resource as Resource);
  return updatedResource
    ? { ...updatedResource, categoryCodes: input.categoryCodes, campaignId: campaignRelation?.campaignId ?? null, campaignRelation }
    : null;
}

export async function deleteResourceById(resourceId: string): Promise<DeleteResourceResult> {
  if (!UUID_PATTERN.test(resourceId)) {
    return { ok: false };
  }

  const { data } = await apolloClient.mutate<DeleteResourceByIdMutationResult, DeleteResourceByIdMutationVariables>({
    mutation: DELETE_RESOURCE_BY_ID_MUTATION,
    variables: { id: resourceId }
  });

  const deletedResource = data?.updateResourceById?.resource;

  return {
    ok: Boolean(deletedResource && deletedResource.id === resourceId && deletedResource.isActive === false),
    deletedResourceId: deletedResource?.id ?? null
  };
}
