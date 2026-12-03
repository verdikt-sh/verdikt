import type { OpenInApp } from "@repo/core/modules/open-in/domain/open-in/open-in.types";

export const DETECTED_APPS_PORT = Symbol("DETECTED_APPS_PORT");

export interface DetectedAppsPort {
  detect(apps: readonly OpenInApp[]): Promise<readonly string[] | null>;
}
