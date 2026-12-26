import { validateServerEnvironment } from "@repo/core/modules/config/config.config";

import { validateBlobStoreSettings } from "~/blob-store/blob-stores";

export function validateEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...validateServerEnvironment(config),
    ...validateBlobStoreSettings(config),
  };
}
