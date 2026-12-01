import type { HostPlatform } from "@repo/core/modules/config/config.config";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

export function hostPlatform(): HostPlatform {
  return new CoreConfigService({}).getHostPlatform();
}
