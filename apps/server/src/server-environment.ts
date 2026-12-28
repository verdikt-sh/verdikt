import { validateServerEnvironment } from "@repo/core/modules/config/config.config";

import { BlobStores } from "~/blob-store/blob-stores";
import { readingFrom } from "~/blob-store/define-blob-store";
import { UpdateWays } from "~/server-update/adapters/server-update/update-ways";

export function validateEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...validateServerEnvironment(config),
    ...new BlobStores(readingFrom(config)).validSettings(),
    ...new UpdateWays(readingFrom(config)).validSettings(),
  };
}
