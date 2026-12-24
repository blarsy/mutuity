import { gql } from "@apollo/client";
import { apolloClient } from "./client";
import { requirePublicAccountState, type PublicState } from "./publicDeletionState";
import { uploadListingImages } from "../images";
import {
  type AccountPatch,
  type Query,
  type QueryAccountByIdArgs
} from "./generated";
import { UpdateAccountProfileDocument, type UpdateAccountProfileMutationVariables } from "./operations.generated";
import {
  ACCOUNT_PROFILE_QUERY,
  CURRENT_ACCOUNT_EMAIL_QUERY,
  DELETE_MY_ACCOUNT_MUTATION,
  REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION
} from "./operations";
import type {
  MyProfileRecord,
  PublicProfileLink,
  PublicProfileNeed,
  PublicProfileResource
} from "../../screens/profile/MyProfileScreen";
import { NeedIntensity } from "./generated";
import type { ProximityLocationValue } from "../../components/primitives/ProximityLocationEditor";

interface AccountProfileQueryResult {
  accountById: Pick<Query, "accountById">["accountById"];
  allResources?: {
    nodes?: Array<{
      id?: string | null;
      title?: string | null;
      description?: string | null;
      imageUrls?: Array<string | null> | null;
      createdAt?: string | null;
      canBeExchanged?: boolean | null;
      canBeGiven?: boolean | null;
    }> | null;
  } | null;
  allNeeds?: {
    nodes?: Array<{
      id?: string | null;
      title?: string | null;
      description?: string | null;
      imageUrls?: Array<string | null> | null;
      createdAt?: string | null;
      proposedTopesAmount?: number | null;
      intensity?: NeedIntensity | null;
    }> | null;
  } | null;
}

function normalizeProfileLinks(value: unknown): PublicProfileLink[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((link) => {
      if (!link || typeof link !== "object") {
        return null;
      }

      const candidate = link as { type?: unknown; label?: unknown; url?: unknown };
      const type = typeof candidate.type === "string" ? candidate.type : "website";
      const url = typeof candidate.url === "string" ? candidate.url : "";
      const label = typeof candidate.label === "string" ? candidate.label : url;

      if (!url) {
        return null;
      }

      return {
        type: ["website", "facebook", "instagram", "x"].includes(type) ? (type as PublicProfileLink["type"]) : "website",
        label,
        url
      };
    })
    .filter((link): link is PublicProfileLink => link !== null);
}

function normalizePublicResources(value: unknown): PublicProfileResource[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((resource) => {
      if (!resource || typeof resource !== "object") {
        return null;
      }

      const candidate = resource as {
        id?: unknown;
        title?: unknown;
        description?: unknown;
        imageUrls?: unknown;
        createdAt?: unknown;
        canBeExchanged?: unknown;
        canBeGiven?: unknown;
      };
      const id = typeof candidate.id === "string" ? candidate.id : "";
      const title = typeof candidate.title === "string" ? candidate.title : "";
      const description = typeof candidate.description === "string" ? candidate.description : "";
      const imageUrls = Array.isArray(candidate.imageUrls)
        ? candidate.imageUrls.filter((item): item is string => typeof item === "string")
        : [];

      if (!id || !title) {
        return null;
      }

      return {
        id,
        title,
        description,
        imageUrls,
        createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : null,
        canBeExchanged: candidate.canBeExchanged === true,
        canBeGifted: candidate.canBeGiven === true
      };
    })
    .filter((resource): resource is PublicProfileResource => resource !== null);
}

function normalizePublicNeeds(value: unknown): PublicProfileNeed[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((need): PublicProfileNeed | null => {
      if (!need || typeof need !== "object") {
        return null;
      }

      const candidate = need as {
        id?: unknown;
        title?: unknown;
        description?: unknown;
        imageUrls?: unknown;
        createdAt?: unknown;
        proposedTopesAmount?: unknown;
        intensity?: unknown;
      };
      const id = typeof candidate.id === "string" ? candidate.id : "";
      const title = typeof candidate.title === "string" ? candidate.title : "";

      if (!id || !title) {
        return null;
      }

      return {
        id,
        title,
        description: typeof candidate.description === "string" ? candidate.description : "",
        imageUrls: Array.isArray(candidate.imageUrls)
          ? candidate.imageUrls.filter((item): item is string => typeof item === "string")
          : [],
        createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : null,
        proposedTokenAmount:
          typeof candidate.proposedTopesAmount === "number" && Number.isFinite(candidate.proposedTopesAmount)
            ? candidate.proposedTopesAmount
            : 0,
        intensity:
          candidate.intensity === NeedIntensity.Commitment ||
          candidate.intensity === NeedIntensity.LegUp ||
          candidate.intensity === NeedIntensity.RareContribution
            ? candidate.intensity
            : NeedIntensity.Sharing
      };
    })
    .filter((need): need is PublicProfileNeed => need !== null);
}

function parseCoordinate(value: unknown): number | undefined {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toProfileRecord(
  account: Pick<NonNullable<AccountProfileQueryResult["accountById"]>, "id" | "displayName" | "avatarUrl" | "location" | "latitude" | "longitude" | "bio" | "preferredLanguage" | "profileLinks">,
  allResources: unknown = [],
  allNeeds: unknown = []
): MyProfileRecord {
  const latitude = parseCoordinate(account.latitude);
  const longitude = parseCoordinate(account.longitude);
  const locationLabel = account.location?.trim() ||
    (latitude !== undefined && longitude !== undefined ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : "");

  return {
    accountId: String(account.id),
    displayName: account.displayName ?? "",
    email: "",
    avatarUrl: account.avatarUrl ?? null,
    location: locationLabel
      ? {
          label: locationLabel,
          ...(latitude !== undefined ? { latitude } : {}),
          ...(longitude !== undefined ? { longitude } : {})
        }
      : null,
    bio: account.bio ?? "",
    preferredLanguage: account.preferredLanguage === "fr" ? "fr" : "en",
    profileLinks: normalizeProfileLinks((account as { profileLinks?: unknown }).profileLinks),
    resources: normalizePublicResources(allResources),
    needs: normalizePublicNeeds(allNeeds)
  };
}

export async function fetchMyProfile(accountId: string): Promise<MyProfileRecord | null> {
  const variables: QueryAccountByIdArgs = { id: accountId };

  const { data } = await apolloClient.query<AccountProfileQueryResult, QueryAccountByIdArgs>({
    query: ACCOUNT_PROFILE_QUERY,
    variables,
    fetchPolicy: "network-only"
  });

  const account = data?.accountById;
  if (!account) {
    return null;
  }

  return toProfileRecord(account, data?.allResources?.nodes ?? [], data?.allNeeds?.nodes ?? []);
}

const PUBLIC_PROFILE_WITH_STATE_QUERY = gql`
  query PublicProfileWithState($id: UUID!) {
    publicAccountState(pId: $id)
    accountById(id: $id) {
      id displayName avatarUrl bio location latitude longitude preferredLanguage profileLinks
    }
    allResources: activeProfileResources(pAccountId: $id, first: 10) {
      nodes { id title description imageUrls createdAt canBeExchanged canBeGiven }
    }
    allNeeds: activeProfileNeeds(pAccountId: $id, first: 10) {
      nodes { id title description imageUrls createdAt proposedTopesAmount intensity }
    }
  }
`;

export async function fetchPublicProfileWithState(accountId: string): Promise<{ state: PublicState; profile: MyProfileRecord | null }> {
  const { data } = await apolloClient.query<AccountProfileQueryResult & { publicAccountState: string | null }, QueryAccountByIdArgs>({
    query: PUBLIC_PROFILE_WITH_STATE_QUERY,
    variables: { id: accountId },
    fetchPolicy: "no-cache",
    context: { queryDeduplication: false }
  });
  const state = requirePublicAccountState(data?.publicAccountState);
  const account = data?.accountById;
  return {
    state,
    profile: state === "ACTIVE" && account && String(account.id) === accountId
      ? toProfileRecord(account, data?.allResources?.nodes ?? [], data?.allNeeds?.nodes ?? []) : null
  };
}

export async function updateMyProfile(
  accountId: string,
  profilePatch: Pick<MyProfileRecord, "displayName" | "location" | "bio" | "profileLinks"> & { preferredLanguage?: "en" | "fr"; avatarUrl?: string | null }
): Promise<MyProfileRecord | null> {
  const locationValue: ProximityLocationValue | null = profilePatch.location ?? null;
  const avatarPatch: Pick<AccountPatch, "avatarUrl"> = profilePatch.avatarUrl === undefined
    ? {}
    : { avatarUrl: profilePatch.avatarUrl ? (await uploadListingImages([profilePatch.avatarUrl]))[0] ?? null : null };
  const variables: UpdateAccountProfileMutationVariables = {
    id: accountId,
    accountPatch: {
      displayName: profilePatch.displayName,
      location: locationValue?.label ?? null,
      latitude: locationValue?.latitude ?? null,
      longitude: locationValue?.longitude ?? null,
      bio: profilePatch.bio,
      profileLinks: profilePatch.profileLinks ?? [],
      ...(profilePatch.preferredLanguage ? { preferredLanguage: profilePatch.preferredLanguage } : {}),
      ...avatarPatch
    }
  };

  const { data } = await apolloClient.mutate({
    mutation: UpdateAccountProfileDocument,
    variables
  });

  const account = data?.updateAccountById?.account;
  if (!account) {
    return null;
  }

  return toProfileRecord(account);
}

interface CurrentAccountEmailQueryResult {
  currentAccountEmail?: string | null;
}

export async function fetchCurrentAccountEmail(): Promise<string | null> {
  const { data } = await apolloClient.query<CurrentAccountEmailQueryResult>({
    query: CURRENT_ACCOUNT_EMAIL_QUERY,
    fetchPolicy: "network-only"
  });

  return data?.currentAccountEmail ?? null;
}

interface RequestAccountEmailChangeMutationResult {
  requestAccountEmailChange?: { boolean?: boolean | null } | null;
}

export async function requestAccountEmailChange(newEmail: string): Promise<void> {
  await apolloClient.mutate<RequestAccountEmailChangeMutationResult, { newIdentifier: string }>({
    mutation: REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION,
    variables: { newIdentifier: newEmail.trim() }
  });
}

export async function deleteMyAccount(): Promise<void> {
  await apolloClient.mutate({
    mutation: DELETE_MY_ACCOUNT_MUTATION
  });
}

export { changeAccountPassword } from "./auth";

