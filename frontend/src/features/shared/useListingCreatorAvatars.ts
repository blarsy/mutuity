import { useMemo } from "react";
import { useQuery } from "@apollo/client/react";
import { parse } from "graphql";

type CreatorAccounts = Record<string, { id: string; avatarUrl: string | null } | null>;

// Search results are custom records without an account relation. Batch the
// existing public account lookup so duplicate creators need only one lookup.
export function useListingCreatorAvatars(creatorIds: (string | null | undefined)[]) {
  const idsKey = JSON.stringify([...new Set(creatorIds.filter((id): id is string => Boolean(id)))].sort());
  const { query, variables, hasIds } = useMemo(() => {
    const ids: string[] = JSON.parse(idsKey);
    const variables: Record<string, string> = {};
    const declarations = ids.map((id, index) => {
      variables[`id${index}`] = id;
      return `$id${index}: UUID!`;
    });
    const selections = ids.map((_id, index) =>
      `creator${index}: accountById(id: $id${index}) { id avatarUrl }`
    );
    return {
      query: parse(ids.length
        ? `query ListingCreatorAvatars(${declarations.join(", ")}) { ${selections.join(" ")} }`
        : "query ListingCreatorAvatars { __typename }"),
      variables,
      hasIds: ids.length > 0
    };
  }, [idsKey]);
  const { data } = useQuery<CreatorAccounts>(query, { variables, skip: !hasIds });

  return useMemo(() => {
    const avatars = new Map<string, string | null>();
    for (const account of Object.values(data ?? {})) {
      if (account?.id) avatars.set(account.id, account.avatarUrl);
    }
    return avatars;
  }, [data]);
}