import type { ChangedStep, FlowComparison, FlowDetail } from "@repo/sdk";

import { formatCount, formatCounted, type Noun } from "~/lib/format";

const STEP: Noun = { one: "step", other: "steps" };

const LINK: Noun = { one: "link changed", other: "links changed" };

export const STEP_CHANGE_LABELS = {
  same: "Unchanged",
  added: "Added",
  changed: "Changed",
  removed: "Removed",
} as const satisfies Record<ChangedStep["change"], string>;

export const CHANGE_TONES = {
  same: "none",
  added: "success",
  changed: "warning",
  removed: "destructive",
} as const satisfies Record<ChangedStep["change"], string>;

export type ChangeTone = (typeof CHANGE_TONES)[ChangedStep["change"]];

export function baseRefLabel(flow: FlowDetail): string {
  return flow.source?.kind === "base" ? flow.source.ref : "the base ref";
}

export function countLineOf({ count }: FlowComparison): string {
  const steps = (
    [
      [count.added, "added"],
      [count.removed, "removed"],
      [count.changed, "changed"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, what], at) =>
      at === 0
        ? `${formatCounted(n, STEP)} ${what}`
        : `${formatCount(n)} ${what}`,
    );
  const links =
    count.linksChanged > 0 ? [formatCounted(count.linksChanged, LINK)] : [];
  const parts = [...steps, ...links];
  return parts.length === 0 ? "No change" : parts.join(" · ");
}

export function isDimmed(step: ChangedStep): boolean {
  return step.change === "same" && !step.linkChanged;
}
