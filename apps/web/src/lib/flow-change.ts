import type {
  ChangedStep,
  FlowChangesRead,
  FlowComparison,
  FlowDetail,
  FlowProblemDetail,
  FlowStep,
} from "@repo/sdk";

import { STEP, stepCountOf } from "~/lib/flow-node";
import { formatCount, formatCounted, type Noun } from "~/lib/format";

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

const TRUST_CHANGES = {
  added: "now trusts its tools",
  removed: "no longer trusts its tools",
} as const satisfies Record<NonNullable<FlowComparison["trustTools"]>, string>;

export type ChangeTone = (typeof CHANGE_TONES)[ChangedStep["change"]];

export type FlowShown = { line: string; comparison: FlowComparison };

export function baseRefLabel(flow: FlowDetail): string {
  return flow.source?.kind === "base" ? flow.source.ref : "the base ref";
}

export function countLineOf({ count, trustTools }: FlowComparison): string {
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
  const trust = trustTools === null ? [] : [TRUST_CHANGES[trustTools]];
  const parts = [...steps, ...links, ...trust];
  const line = parts.length === 0 ? "no change" : parts.join(" · ");
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}`;
}

export function isDimmed(step: ChangedStep): boolean {
  return step.change === "same" && !step.linkChanged;
}

export function hasChange({ steps, trustTools }: FlowComparison): boolean {
  return trustTools !== null || steps.some((step) => !isDimmed(step));
}

function unchanged(steps: readonly FlowStep[]): FlowComparison {
  return {
    trustTools: null,
    steps: steps.map((step) => ({
      ...step,
      change: "same",
      linkChanged: false,
      next: step.next.map((edge) => ({ ...edge, change: "same" })),
      diff: { lines: [], added: 0, removed: 0 },
    })),
    count: { added: 0, changed: 0, removed: 0, linksChanged: 0 },
  };
}

export function flowShownOf(
  flow: FlowDetail,
  changes: FlowChangesRead,
): FlowShown {
  const comparison =
    changes?.sinceRequest ?? changes?.base ?? unchanged(flow.steps);
  return {
    comparison,
    line: hasChange(comparison)
      ? countLineOf(comparison)
      : stepCountOf(comparison.steps.length),
  };
}

export function workingStepCountOf(flow: FlowDetail): number {
  return (flow.localChanges ?? flow).stepCount;
}

export function workingProblemOf(flow: FlowDetail): FlowProblemDetail | null {
  return flow.localChanges === null
    ? flow.problemDetail
    : flow.localChanges.problemDetail;
}
