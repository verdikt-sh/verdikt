import type { HostPlatform } from "@repo/core/modules/config/config.config";

export const FILE_OFFERED: Record<HostPlatform, boolean> = {
  darwin: false,
  linux: true,
};
