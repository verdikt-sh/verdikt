import type { BreakingChanges } from "@repo/sdk";

export function hasBreakingNews({
  changes,
  isComplete,
}: BreakingChanges): boolean {
  return changes.length > 0 || !isComplete;
}
