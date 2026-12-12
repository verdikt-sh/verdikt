import type { InsightsStoragePolicyInput } from "@repo/sdk";
import { storedKindName } from "@repo/sdk/storage-alert-words";

export type PrunableKind = InsightsStoragePolicyInput["kind"];

const PRUNABLE: readonly PrunableKind[] = [
  "conversations",
  "documents",
  "comments",
  "frictions",
  "skill-uses",
  "load",
];

function rankOf(kind: string): number {
  const rank = PRUNABLE.findIndex((known) => known === kind);
  return rank === -1 ? PRUNABLE.length : rank;
}

export function kindName(kind: string): string {
  return storedKindName(kind) ?? kind;
}

export function inKindOrder<Stored extends { kind: string }>(
  kinds: readonly Stored[],
): Stored[] {
  return kinds.toSorted((one, other) => rankOf(one.kind) - rankOf(other.kind));
}

export function prunableKind(kind: string): PrunableKind | undefined {
  return PRUNABLE.find((prunable) => prunable === kind);
}
