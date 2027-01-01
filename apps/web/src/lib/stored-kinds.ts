import type { InsightsStoragePolicyInput } from "@repo/sdk";
import { storedKindName } from "@repo/sdk/storage-alert-words";

export type PrunableKind = InsightsStoragePolicyInput["kind"];

export type FixedKind = { kind: string; name: string; kept: string };

const PRUNABLE: readonly PrunableKind[] = [
  "conversations",
  "documents",
  "replaced-documents",
  "load",
  "comments",
  "skill-uses",
  "frictions",
];

export const FIXED_KINDS: readonly FixedKind[] = [
  { kind: "costs", name: "Costs", kept: "Always, for the reports" },
  {
    kind: "tasks",
    name: "Tasks, labels and activity",
    kept: "Always, the board needs them",
  },
  {
    kind: "automations",
    name: "Automations",
    kept: "Until their owner deletes them",
  },
  { kind: "members", name: "Members and devices", kept: "Until they leave" },
];

function rankOf(kind: string): number {
  const rank = PRUNABLE.findIndex((known) => known === kind);
  return rank === -1 ? PRUNABLE.length : rank;
}

export function kindName(kind: string): string {
  return (
    storedKindName(kind) ??
    FIXED_KINDS.find((fixed) => fixed.kind === kind)?.name ??
    kind
  );
}

export function inKindOrder<Stored extends { kind: string }>(
  kinds: readonly Stored[],
): Stored[] {
  return kinds.toSorted((one, other) => rankOf(one.kind) - rankOf(other.kind));
}

export function prunableKind(kind: string): PrunableKind | undefined {
  return PRUNABLE.find((prunable) => prunable === kind);
}
