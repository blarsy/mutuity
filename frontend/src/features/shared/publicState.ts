import { gql } from "@apollo/client";

// SSR sends these as strings; the annotations also include them in codegen.
export const PUBLIC_LISTING_STATE_QUERY = /* GraphQL */ `
  query PublicListingState($kind: String!, $id: UUID!) {
    publicListingState(pKind: $kind, pId: $id)
  }
`;

export const PUBLIC_ACCOUNT_STATE_QUERY = /* GraphQL */ `
  query PublicAccountState($id: UUID!) {
    publicAccountState(pId: $id)
  }
`;

export const PUBLIC_LISTING_STATE_DOCUMENT = gql(PUBLIC_LISTING_STATE_QUERY);

export const RESOURCE_DETAIL_WITH_STATE_DOCUMENT = gql(`
  query ResourceDetailWithState($resourceId: UUID!) {
    publicListingState(pKind: "resource", pId: $resourceId)
    resourceById(id: $resourceId) {
      id creatorAccountId title description location latitude longitude intensity
      defaultTokenAmount imageUrls categoryLabels isProduct isService canBeGiven
      canBeExchanged canBeTakenAway canBeDelivered expiresAt isActive createdAt updatedAt
      accountByCreatorAccountId { id displayName externalSubject avatarUrl }
    }
  }
`);

export type PublicListingStateData = { publicListingState: string | null };
export type PublicAccountStateData = { publicAccountState: string | null };