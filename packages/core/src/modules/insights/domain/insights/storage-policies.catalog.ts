import type { StoragePolicyLimits } from "@repo/core/modules/insights/domain/insights/insights.types";

export function needsStoragePolicies({
  afterArchiveDays,
  whenFull,
}: StoragePolicyLimits): boolean {
  return afterArchiveDays !== null || whenFull === "stop";
}
