import { useCallback, useEffect, useMemo, useState } from "react";
import * as ExpoLocation from "expo-location";

import type { ProximityLocationValue } from "../../components/primitives/ProximityLocationEditor";
import { fetchMyProfile } from "../graphql/profile";

export const DEFAULT_SEARCH_DISTANCE_KM = 50;
export const TOURNAI_SEARCH_COORDINATES = { latitude: 50.6072, longitude: 3.3889 };

type AutomaticLocation = {
  accountId: string | null;
  source: "account" | "device";
  value: ProximityLocationValue;
};

function hasValidCoordinates(value: ProximityLocationValue | null | undefined): value is ProximityLocationValue & { latitude: number; longitude: number } {
  return typeof value?.latitude === "number" && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90 &&
    typeof value.longitude === "number" && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180;
}

/** Resolve device and account locations independently; an explicit choice always wins. */
export function useSearchReferenceLocation(accountId: string | null, fallbackLabel: string, deviceLabel: string) {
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
            setAutomatic((previous) => previous?.accountId === accountId && previous.source === "device"
              ? previous : { accountId, source: "account", value });
          }
        } catch {
          // Keep the fallback when the profile is unavailable.
        }
      })();
    }

    void (async () => {
      try {
        const permission = await ExpoLocation.requestForegroundPermissionsAsync();
        if (!active || !permission.granted) return;
        const position = await ExpoLocation.getCurrentPositionAsync({ accuracy: ExpoLocation.Accuracy.Balanced });
        const value = { label: "", latitude: position.coords.latitude, longitude: position.coords.longitude };
        if (active && hasValidCoordinates(value)) setAutomatic({ accountId, source: "device", value });
      } catch {
        // Permission denial, unavailable services, and GPS failures use account or Tournai.
      }
    })();

    return () => { active = false; };
  }, [accountId]);

  const setReferenceLocation = useCallback((value: ProximityLocationValue | null) => {
    setExplicit({ accountId, value });
  }, [accountId]);
  const resetReferenceLocation = useCallback(() => setExplicit(null), []);
  const resolvedAutomatic = useMemo(() => automatic?.accountId === accountId
    ? automatic.source === "device" ? { ...automatic.value, label: deviceLabel } : automatic.value
    : fallback, [accountId, automatic, deviceLabel, fallback]);
  const referenceLocation = explicit?.accountId === accountId ? explicit.value : resolvedAutomatic;

  return { referenceLocation, setReferenceLocation, resetReferenceLocation };
}