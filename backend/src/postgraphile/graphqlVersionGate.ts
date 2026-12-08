import type { RequestHandler } from "express";
import { isVersionBelowFloor, type AppPlatform, type AppVersionFloor } from "./version.js";

export function createGraphqlVersionGate(getFloor: () => Promise<AppVersionFloor>): RequestHandler {
  return async (req, res, next) => {
    const version = req.headers["x-app-version"];
    const platformRaw = req.headers["x-app-platform"];
    if (typeof version !== "string" || version.length === 0) {
      next();
      return;
    }

    const platform: AppPlatform | null =
      platformRaw === "ios" || platformRaw === "android" ? platformRaw : null;
    const floor = await getFloor();
    if (!isVersionBelowFloor(version, platform, floor)) {
      next();
      return;
    }

    const minimumVersion = platform === "android" ? floor.minAndroidSemver : floor.minIosSemver;
    res.status(200).json({
      errors: [{
        message: "A newer version of the app is required to continue.",
        extensions: { code: "APP_UPDATE_REQUIRED", minimumVersion }
      }]
    });
  };
}