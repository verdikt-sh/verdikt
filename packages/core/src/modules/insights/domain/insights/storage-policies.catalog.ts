import type { StoragePolicyLimits } from "@repo/core/modules/insights/domain/insights/insights.types";

export function needsStoragePolicies({
  kind,
  afterArchiveDays,
  whenFull,
}: StoragePolicyLimits): boolean {
  return (
    kind === "replaced-documents" ||
    afterArchiveDays !== null ||
    whenFull === "stop"
  );
}
