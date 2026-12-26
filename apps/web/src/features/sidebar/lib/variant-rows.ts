import type { TaskRun, TaskRunStep } from "@repo/sdk";

import {
  heldRowKey,
  rowKeysOf,
  sessionRowKey,
  stepRowKey,
  variantRowKey,
  type VariantsRowKey,
  variantsRowKey,
} from "~/features/sidebar/lib/row-keys";
import {
  attentionOf,
  groupAttention,
  NO_ATTENTION,
} from "~/features/sidebar/lib/run-attention";
import {
  agentShown,
  type RowPosition,
  type RowRun,
  runLinesOf,
  type SubShown,
  subStepsOf,
} from "~/features/sidebar/lib/run-lines";
import type { TreeRow } from "~/features/sidebar/lib/tree-rows";
import type { AgentLabel } from "~/lib/agent";
import { LANE_OUTCOMES } from "~/lib/lanes";
import { variantTargetOf } from "~/lib/left-variants";
import { subFlowAt } from "~/lib/step-runs";
import {
  type RunVariant,
  variantCountOf,
  variantDotOf,
  variantMarkOf,
  variantPlaceOf,
} from "~/lib/step-variants";

function asideOf(variants: readonly RunVariant[]): string | null {
  const kept = variants.find((variant) => variant.kept === "kept");
  return kept === undefined ? variantPlaceOf(variants) : `${kept.label} kept`;
}

function groupHolds(
  run: Pick<RowRun, "runId" | "taskId" | "steps">,
  { variants, key }: { variants: readonly RunVariant[]; key: string },
): boolean {
  return rowKeysOf({
    ...run,
    steps: run.steps.filter((step) =>
      variants.some(({ seq }) => seq === step.seq),
    ),
  }).includes(heldRowKey(key));
}

export function variantsRowHolding(
  runs: readonly TaskRun[],
  key: string | null,
): VariantsRowKey | null {
  if (key === null) return null;
  const listed = runs.flatMap((run) => [
    run,
    ...run.steps.flatMap(({ sub }) =>
      sub === null ? [] : [{ ...subStepsOf(sub), taskId: run.taskId }],
    ),
  ]);
  for (const run of listed) {
    const group = runLinesOf(run).find(
      ({ step, kept }) =>
        !kept &&
        step.variants !== null &&
        groupHolds(run, { variants: step.variants, key }),
    );
    if (group !== undefined) {
      return variantsRowKey({ ...run, seq: group.step.seq });
    }
  }
  return null;
}

function variantsOpen(
  run: RowRun,
  {
    key,
    variants,
    shown,
  }: {
    key: VariantsRowKey;
    variants: readonly RunVariant[];
    shown: SubShown;
  },
): boolean {
  if (shown.expanded.has(key)) return true;
  if (shown.folded.has(key)) return false;
  return (
    variants.every(({ kept }) => kept === null) ||
    (shown.open !== null && groupHolds(run, { variants, key: shown.open }))
  );
}

function laneMarksOf(run: RowRun, step: TaskRunStep): string[] | null {
  if (step.join !== "all") return null;
  const merge = run.steps.find(
    (other) => other.seq > step.seq && other.merge !== null,
  )?.merge;
  return merge?.lanes.map(({ outcome }) => LANE_OUTCOMES[outcome]) ?? null;
}

function variantAgentOf(run: RowRun, { seq }: RunVariant): AgentLabel | null {
  const played = run.steps.find((step) => step.seq === seq);
  return played === undefined ? null : agentShown(run, played);
}

export function variantRows(
  { run, step, shown }: { run: RowRun; step: TaskRunStep; shown: SubShown },
  position: RowPosition,
): TreeRow[] {
  const variants = step.variants ?? [];
  const key = variantsRowKey({ ...run, seq: step.seq });
  const expanded = variantsOpen(run, { key, variants, shown });
  const child = {
    ...position,
    parent: key,
    runId: run.runId,
    setSize: variants.length,
  };
  const marks = laneMarksOf(run, step);
  const attentions = variants.map((variant) =>
    attentionOf(
      run,
      run.steps.filter(({ seq }) => seq === variant.seq),
    ),
  );
  const group: TreeRow = {
    kind: "variants",
    key,
    label: `${step.stepId} · ${variantCountOf(variants, step.join)}`,
    aside: asideOf(variants),
    expanded,
    attention: expanded
      ? groupAttention([attentionOf(run, [step]), ...attentions])
      : attentionOf(
          run,
          run.steps.filter((played) =>
            variants.some(({ seq }) => seq === played.seq),
          ),
        ),
    ...position,
    runId: run.runId,
  };
  if (!expanded) return [group];
  return [
    group,
    ...variants.map((variant, index): TreeRow => {
      const open = variantTargetOf(run, {
        variant,
        sessions: run.sessions,
      });
      return {
        kind: "variant",
        key:
          open === null
            ? variantRowKey({ ...run, seq: step.seq }, variant.rank)
            : open.kind === "session"
              ? sessionRowKey(run.taskId, open.sessionId)
              : stepRowKey({ ...run, seq: open.seq }),
        label: variant.label,
        mark:
          marks?.[index] ??
          variantMarkOf(variant, subFlowAt(run.steps, variant.seq)),
        agent: variantAgentOf(run, variant),
        colour: variantDotOf(variant),
        open,
        worktree: variant.worktree,
        attention: attentions[index] ?? NO_ATTENTION,
        ...child,
        posInSet: index + 1,
      };
    }),
  ];
}
