import type { NeedSearchLocation } from "./types";

export const TOURNAI_CITY_CENTRE: NeedSearchLocation = {
  latitude: 50.6072,
  longitude: 3.3889,
  source: "fallback"
};

export const TOURNAI_CENTRE_ADDRESS = "Rue du Curé Notre Dame 15, 7500 Tournai, Belgium";
type PartialLocation = {
  latitude: number | string;
  longitude: number | string;
};

function normalizeCoordinates(location?: PartialLocation | null) {
  if (!location) {
    return undefined;
  }

  if (
    (typeof location.latitude === "string" && !location.latitude.trim())
    || (typeof location.longitude === "string" && !location.longitude.trim())
  ) {
    return undefined;
  }

  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return undefined;
  }

  return { latitude, longitude };
}

export function resolveNeedSearchLocation(input: {
  explicitLocation?: PartialLocation | null;
  accountLocation?: PartialLocation | null;
  browserLocation?: PartialLocation | null;
}): NeedSearchLocation {
  const explicitLocation = normalizeCoordinates(input.explicitLocation);
  if (explicitLocation) {
    return {
      ...explicitLocation,
      source: "explicit"
    };
  }

  const browserLocation = normalizeCoordinates(input.browserLocation);
  if (browserLocation) {
    return {
      ...browserLocation,
      source: "browser"
    };
  }

  const accountLocation = normalizeCoordinates(input.accountLocation);
  if (accountLocation) {
    return {
      ...accountLocation,
      source: "account"
    };
  }

  return TOURNAI_CITY_CENTRE;
}

export async function getBrowserLocation(): Promise<NeedSearchLocation | undefined> {
  if (typeof window === "undefined" || !("geolocation" in navigator)) {
    return undefined;
  }

  return new Promise(resolve => {
    navigator.geolocation.getCurrentPosition(
      position => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          source: "browser"
        });
      },
      () => resolve(undefined),
      {
        enableHighAccuracy: false,
        timeout: 5000,
        maximumAge: 5 * 60 * 1000
      }
    );
  });
}
