import { validateServerEnvironment } from "@repo/core/modules/config/config.config";

import { BlobStores } from "~/blob-store/blob-stores";
import { readingFrom } from "~/blob-store/define-blob-store";

export function validateEnvironment(
  config: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...validateServerEnvironment(config),
    ...new BlobStores(readingFrom(config)).validSettings(),
  };
}
