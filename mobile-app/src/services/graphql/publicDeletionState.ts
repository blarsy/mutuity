import { gql } from "@apollo/client";

import { apolloClient } from "./client";

export type PublicState = "ACTIVE" | "DELETED" | "UNAVAILABLE";

export function requirePublicState(value: unknown): PublicState {
  if (value === "ACTIVE" || value === "DELETED" || value === "UNAVAILABLE") return value;
  throw new Error("Public state unavailable");
}

// Account state is nullable for missing or unverified accounts; listing state is not.
export function requirePublicAccountState(value: unknown): PublicState {
  return value === null ? "UNAVAILABLE" : requirePublicState(value);
}

const PUBLIC_LISTING_STATE_QUERY = gql`
  query PublicListingState($kind: String!, $id: UUID!) {
    publicListingState(pKind: $kind, pId: $id)
  }
`;

const PUBLIC_ACCOUNT_STATE_QUERY = gql`
  query PublicAccountState($id: UUID!) {
    publicAccountState(pId: $id)
  }
`;

export async function fetchPublicListingState(kind: "resource" | "need", id: string): Promise<string | null> {
  const { data } = await apolloClient.query<{ publicListingState: string | null }>({
    query: PUBLIC_LISTING_STATE_QUERY,
    variables: { kind, id },
    fetchPolicy: "no-cache",
    context: { queryDeduplication: false }
  });
  if (!data || !("publicListingState" in data)) throw new Error("Listing state unavailable");
  return data.publicListingState;
}

export async function fetchPublicAccountState(id: string): Promise<string | null> {
  const { data } = await apolloClient.query<{ publicAccountState: string | null }>({
    query: PUBLIC_ACCOUNT_STATE_QUERY,
    variables: { id },
    fetchPolicy: "no-cache",
    context: { queryDeduplication: false }
  });
  if (!data || !("publicAccountState" in data)) throw new Error("Account state unavailable");
  return data.publicAccountState;
}