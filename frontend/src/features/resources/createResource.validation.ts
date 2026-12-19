import * as Yup from "yup";

import type { ResourceIntensity } from "./types";
import { isValidDateTimeLocalValue } from "../../components/dateTime";

export type CreateResourceValues = {
  title: string;
  description: string;
  imageUrls: string[];
  location: string;
  latitude: number | "";
  longitude: number | "";
  intensity: ResourceIntensity;
  defaultTokenAmount: number | "";
  categoryCodes: number[];
  campaignId: string;
  isProduct: boolean;
  isService: boolean;
  canBeGiven: boolean;
  canBeExchanged: boolean;
  canBeTakenAway: boolean;
  canBeDelivered: boolean;
  expiresAt: string;
};

export const createResourceInitialValues: CreateResourceValues = {
  title: "",
  description: "",
  imageUrls: [],
  location: "",
  latitude: "",
  longitude: "",
  intensity: "sharing",
  defaultTokenAmount: "",
  categoryCodes: [],
  campaignId: "",
  isProduct: true,
  isService: false,
  canBeGiven: true,
  canBeExchanged: false,
  canBeTakenAway: true,
  canBeDelivered: false,
  expiresAt: ""
};

export function isTokenAmountWithinIntensityRange(
  intensity: ResourceIntensity,
  tokenAmount: number | null | undefined
) {
  if (tokenAmount == null) {
    return true;
  }

  switch (intensity) {
    case "leg_up":
      return tokenAmount >= 1 && tokenAmount <= 99;
    case "sharing":
      return tokenAmount >= 100 && tokenAmount <= 999;
    case "commitment":
      return tokenAmount >= 1000 && tokenAmount <= 4999;
    case "rare_contribution":
      return tokenAmount >= 5000 && tokenAmount <= 20000;
    default:
      return false;
  }
}

export function getTokenRangeLabel(intensity: ResourceIntensity) {
  switch (intensity) {
    case "leg_up":
      return "1–99";
    case "sharing":
      return "100–999";
    case "commitment":
      return "1000–4999";
    case "rare_contribution":
      return "5000–20000";
    default:
      return "";
  }
}

export function normalizeOptionalResourceCoordinate(
  value: number | string | null | undefined
): number | undefined {
  if (value == null || (typeof value === "string" && value.trim() === "")) {
    return undefined;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

export function toGraphQLResourceIntensity(intensity: ResourceIntensity) {
  switch (intensity) {
    case "leg_up":
      return "LEG_UP" as const;
    case "sharing":
      return "SHARING" as const;
    case "commitment":
      return "COMMITMENT" as const;
    case "rare_contribution":
      return "RARE_CONTRIBUTION" as const;
    default:
      return "SHARING" as const;
  }
}

const optionalIntegerField = Yup.number()
  .transform((value, originalValue) => (originalValue === "" || originalValue == null ? null : value))
  .nullable()
  .integer("Use a whole number")
  .min(1, "Use a positive number")
  .max(20000, "Use no more than 20000 Topes")
  .optional();

export const createResourceValidationSchema = Yup.object({
  title: Yup.string().trim().required("Title is required"),
  description: Yup.string().max(8000, "Description must be 8000 characters or fewer"),
  imageUrls: Yup.array().of(Yup.string().url().required()).default([]),
  location: Yup.string().trim().optional(),
  latitude: Yup.number()
    .transform((value, originalValue) => (originalValue === "" || originalValue == null ? null : value))
    .nullable()
    .min(-90, "Latitude must be at least -90")
    .max(90, "Latitude must be at most 90")
    .optional(),
  longitude: Yup.number()
    .transform((value, originalValue) => (originalValue === "" || originalValue == null ? null : value))
    .nullable()
    .min(-180, "Longitude must be at least -180")
    .max(180, "Longitude must be at most 180")
    .optional(),
  intensity: Yup.mixed<ResourceIntensity>()
    .oneOf(["leg_up", "sharing", "commitment", "rare_contribution"])
    .required("Intensity is required"),
  defaultTokenAmount: optionalIntegerField,
  categoryCodes: Yup.array().of(Yup.number().integer().required()).default([]),
  campaignId: Yup.string().uuid().optional(),
  isProduct: Yup.boolean().required(),
  isService: Yup.boolean().required(),
  canBeGiven: Yup.boolean().required(),
  canBeExchanged: Yup.boolean().required(),
  canBeTakenAway: Yup.boolean().required(),
  canBeDelivered: Yup.boolean().required(),
  expiresAt: Yup.string().test("valid-date", "Enter a valid date and time", value => !value || isValidDateTimeLocalValue(value)).optional()
})
  .test("product-or-service", function (value) {
    if (!value || value.isProduct || value.isService) {
      return true;
    }

    return this.createError({
      path: "isService",
      message: "Select product, service, or both"
    });
  })
  .test("token-range", function (value) {
    if (!value) {
      return true;
    }

    const tokenAmount =
      typeof value.defaultTokenAmount === "number"
        ? value.defaultTokenAmount
        : value.defaultTokenAmount == null
          ? null
          : Number(value.defaultTokenAmount);

    if (tokenAmount == null || Number.isNaN(tokenAmount)) {
      return true;
    }

    if (isTokenAmountWithinIntensityRange(value.intensity, tokenAmount)) {
      return true;
    }

    return this.createError({
      path: "defaultTokenAmount",
      message: "Suggested token amount does not match the selected intensity"
    });
  })
  .test("future-expiration", function (value) {
    if (!value?.expiresAt) {
      return true;
    }

    const timestamp = new Date(value.expiresAt).getTime();

    if (!Number.isNaN(timestamp) && timestamp > Date.now()) {
      return true;
    }

    return this.createError({
      path: "expiresAt",
      message: "Expiration must be in the future"
    });
  });
