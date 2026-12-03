import { useCallback, useEffect, useMemo, useState } from "react";

import type { ProximityLocationValue } from "../../components/primitives/ProximityLocationEditor";
import { fetchMyProfile } from "../graphql/profile";

export const DEFAULT_SEARCH_DISTANCE_KM = 50;
export const TOURNAI_SEARCH_COORDINATES = { latitude: 50.6072, longitude: 3.3889 };

type AutomaticLocation = {
  accountId: string | null;
  value: ProximityLocationValue;
};

function hasValidCoordinates(value: ProximityLocationValue | null | undefined): value is ProximityLocationValue & { latitude: number; longitude: number } {
  return typeof value?.latitude === "number" && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90 &&
    typeof value.longitude === "number" && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180;
}

/** Use the saved address or fallback until the user explicitly chooses a location. */
export function useSearchReferenceLocation(accountId: string | null, fallbackLabel: string) {
  const fallback = useMemo(() => ({ label: fallbackLabel, ...TOURNAI_SEARCH_COORDINATES }), [fallbackLabel]);
  const [automatic, setAutomatic] = useState<AutomaticLocation | null>(null);
  const [explicit, setExplicit] = useState<{ accountId: string | null; value: ProximityLocationValue | null } | null>(null);

  useEffect(() => {
    let active = true;
    setAutomatic(null);
    setExplicit(null);

    if (accountId) {
      void (async () => {
        try {
          const value = (await fetchMyProfile(accountId))?.location;
          if (active && hasValidCoordinates(value)) {
            setAutomatic({ accountId, value });
          }
        } catch {
          // Keep the fallback when the profile is unavailable.
        }
      })();
    }

    return () => { active = false; };
  }, [accountId]);

  const setReferenceLocation = useCallback((value: ProximityLocationValue | null) => {
    setExplicit({ accountId, value });
  }, [accountId]);
  const resetReferenceLocation = useCallback(() => setExplicit(null), []);
  const resolvedAutomatic = useMemo(() => automatic?.accountId === accountId
    ? automatic.value
    : fallback, [accountId, automatic, fallback]);
  const referenceLocation = explicit?.accountId === accountId ? explicit.value : resolvedAutomatic;

  return { referenceLocation, setReferenceLocation, resetReferenceLocation };
}