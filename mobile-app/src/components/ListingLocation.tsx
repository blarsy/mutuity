import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import * as ExpoLocation from "expo-location";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { ActivityIndicator, Icon, IconButton, Text } from "react-native-paper";
import { useTranslation } from "react-i18next";

import { fetchMyProfile } from "../services/graphql/profile";
import { appFontFamilies } from "../theme/fonts";
import { designTokens } from "../theme/tokens";

const MAP_REGION_DELTA = 0.02;
const mapProviderProps: { provider?: typeof PROVIDER_GOOGLE } = Platform.OS === "android" ? { provider: PROVIDER_GOOGLE } : {};

type Coordinates = { latitude: number; longitude: number };
type LocationOrigin = Coordinates & { source: "device" | "account" };

interface ListingLocationProps {
  address: string | null | undefined;
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  currentAccountId?: string | null;
}

function isValidCoordinates(value: { latitude?: number | null | undefined; longitude?: number | null | undefined } | null | undefined): value is Coordinates {
  return typeof value?.latitude === "number" && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90 &&
    typeof value.longitude === "number" && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180;
}

function calculateDistanceKm(from: Coordinates, to: Coordinates): number {
  const radians = (degrees: number): number => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const rawHaversine = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  const haversine = Math.min(1, Math.max(0, rawHaversine));
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function navigationUrl(address: string, coordinates: Coordinates | null): string {
  const destination = encodeURIComponent(address || (coordinates ? `${coordinates.latitude},${coordinates.longitude}` : ""));
  return Platform.OS === "ios"
    ? `http://maps.apple.com/?daddr=${destination}`
    : `geo:0,0?q=${destination}`;
}

export function ListingLocation({ address, latitude, longitude, currentAccountId = null }: ListingLocationProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [savedOrigin, setSavedOrigin] = useState<LocationOrigin | null>(null);
  const [selectedOrigin, setSelectedOrigin] = useState<LocationOrigin | null>(null);
  const [refreshingDevice, setRefreshingDevice] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [deviceError, setDeviceError] = useState<"permission" | "unavailable" | null>(null);
  const locationGeneration = useRef(0);
  const targetCoordinates = useMemo(() => {
    const value = { latitude, longitude };
    return isValidCoordinates(value) ? value : null;
  }, [latitude, longitude]);
  const cleanAddress = address?.trim() ?? "";
  const visibleAddress = cleanAddress || t("noAddressDefinedLabel", { defaultValue: "No address defined" });
  const mapRegion = useMemo(() => targetCoordinates ? {
    ...targetCoordinates,
    latitudeDelta: MAP_REGION_DELTA,
    longitudeDelta: MAP_REGION_DELTA
  } : null, [targetCoordinates]);

  useEffect(() => {
    let active = true;
    locationGeneration.current += 1;
    setSavedOrigin(null);
    setSelectedOrigin(null);
    setDeviceError(null);
    setRefreshingDevice(false);
    setInitializing(Boolean(targetCoordinates && currentAccountId));

    if (targetCoordinates && currentAccountId) {
      void fetchMyProfile(currentAccountId).then((profile) => {
        const location = profile?.location;
        if (!active || !isValidCoordinates(location)) return;
        const origin: LocationOrigin = { latitude: location.latitude, longitude: location.longitude, source: "account" };
        setSavedOrigin(origin);
        setSelectedOrigin((current) => current?.source === "device" ? current : origin);
      }).catch(() => undefined).finally(() => {
        if (active) setInitializing(false);
      });
    }

    return () => { active = false; locationGeneration.current += 1; };
  }, [currentAccountId, targetCoordinates]);

  const handleRefreshDeviceLocation = useCallback(async () => {
    const generation = locationGeneration.current;
    setRefreshingDevice(true);
    setDeviceError(null);
    try {
      let permission = await ExpoLocation.getForegroundPermissionsAsync();
      if (!permission.granted) permission = await ExpoLocation.requestForegroundPermissionsAsync();
      if (locationGeneration.current !== generation) return;
      if (!permission.granted) {
        setDeviceError("permission");
        return;
      }
      const position = await ExpoLocation.getCurrentPositionAsync({ accuracy: ExpoLocation.Accuracy.Balanced });
      if (locationGeneration.current !== generation) return;
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      if (isValidCoordinates(coordinates)) setSelectedOrigin({ ...coordinates, source: "device" });
      else setDeviceError("unavailable");
    } catch {
      if (locationGeneration.current === generation) setDeviceError("unavailable");
    } finally {
      if (locationGeneration.current === generation) setRefreshingDevice(false);
    }
  }, []);

  const handleOpenNavigation = useCallback(() => {
    const url = navigationUrl(cleanAddress, targetCoordinates);
    void Linking.openURL(url).catch(() => {
      const fallback = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(cleanAddress || (targetCoordinates ? `${targetCoordinates.latitude},${targetCoordinates.longitude}` : ""))}`;
      void Linking.openURL(fallback).catch(() => undefined);
    });
  }, [cleanAddress, targetCoordinates]);

  const distanceLabel = useMemo(() => {
    if (!targetCoordinates || !selectedOrigin) return null;
    const distance = calculateDistanceKm(selectedOrigin, targetCoordinates);
    const formattedDistance = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(distance);
    return t("listingDistanceApproximate", { defaultValue: "About {{distance}} km away", distance: formattedDistance });
  }, [i18n.language, selectedOrigin, t, targetCoordinates]);
  const originLabel = selectedOrigin?.source === "device"
    ? t("listingDistanceFromCurrentLocation", { defaultValue: "Calculated from your current location" })
    : selectedOrigin?.source === "account"
      ? t("listingDistanceFromSavedAddress", { defaultValue: "Calculated from your saved address" })
      : null;

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={t("listingAddressActionsLabel", { defaultValue: "Address and navigation options" })}
        onPress={() => setExpanded((value) => !value)}
        style={styles.addressPressable}
      >
        <Text variant="bodySmall" style={styles.addressText}>{visibleAddress}</Text>
        <Icon source={expanded ? "chevron-up" : "chevron-down"} size={20} color={designTokens.colors.primary} />
      </Pressable>

      {expanded ? (
        <Pressable accessibilityRole="button" onPress={handleOpenNavigation} style={styles.navigationAction}>
          <Icon source="navigation-variant" size={20} color={designTokens.colors.primary} />
          <Text variant="bodyMedium" style={styles.actionText}>
            {t("openInNavigationAppLabel", { defaultValue: "Open in navigation app" })}
          </Text>
        </Pressable>
      ) : null}

      {targetCoordinates ? (
        <>
          <View style={styles.distanceRow}>
            <View style={styles.distanceCopy}>
              <Text variant="bodyMedium" style={styles.distanceText}>
                {initializing && !selectedOrigin
                  ? t("listingDistanceCalculating", { defaultValue: "Calculating distance…" })
                  : distanceLabel ?? t("listingDistanceUnavailable", { defaultValue: "Distance unavailable" })}
              </Text>
              {originLabel ? <Text variant="bodySmall" style={styles.originText}>{originLabel}</Text> : null}
            </View>
            {refreshingDevice ? <ActivityIndicator size="small" /> : null}
            <IconButton
              icon="crosshairs-gps"
              size={22}
              disabled={refreshingDevice}
              accessibilityLabel={t("recalculateFromCurrentLocationLabel", { defaultValue: "Recalculate distance from current location" })}
              onPress={() => void handleRefreshDeviceLocation()}
            />
            {savedOrigin ? (
              <IconButton
                icon="home-map-marker"
                size={22}
                accessibilityLabel={t("recalculateFromSavedAddressLabel", { defaultValue: "Recalculate distance from saved address" })}
                onPress={() => {
                  locationGeneration.current += 1;
                  setRefreshingDevice(false);
                  setDeviceError(null);
                  setSelectedOrigin(savedOrigin);
                }}
              />
            ) : null}
          </View>
          {deviceError ? (
            <Text variant="bodySmall" style={styles.errorText} accessibilityRole="alert">
              {deviceError === "permission"
                ? t("locationPermissionDeniedLabel", { defaultValue: "Location permission is required to use your current location." })
                : t("currentLocationUnavailableLabel", { defaultValue: "Unable to retrieve your current location right now." })}
            </Text>
          ) : null}
          {mapRegion ? (
            <View testID="listing-location-map" style={styles.mapContainer}>
              <MapView
                style={styles.map}
                mapType="standard"
                region={mapRegion}
                scrollEnabled={false}
                zoomEnabled={false}
                rotateEnabled={false}
                pitchEnabled={false}
                moveOnMarkerPress={false}
                showsUserLocation={false}
                {...mapProviderProps}
              >
                <Marker coordinate={targetCoordinates} />
              </MapView>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 6 },
  addressPressable: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  addressText: { flex: 1, paddingVertical: 5, fontFamily: appFontFamilies.general },
  navigationAction: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  actionText: { color: designTokens.colors.primary, fontFamily: appFontFamilies.general },
  distanceRow: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 48 },
  distanceCopy: { flex: 1, gap: 2 },
  distanceText: { fontFamily: appFontFamilies.altGeneral },
  originText: { color: "#555555", fontFamily: appFontFamilies.general },
  errorText: { color: designTokens.colors.primary, fontFamily: appFontFamilies.general },
  mapContainer: { width: "100%", height: 220, borderRadius: 12, overflow: "hidden", backgroundColor: "#ffffff" },
  map: { width: "100%", height: 220 }
});
