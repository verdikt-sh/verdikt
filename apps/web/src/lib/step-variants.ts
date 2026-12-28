import type {
  StepRun,
  StepTarget,
  StepWithRuns,
  SubFlowRun,
  TaskRunStep,
} from "@repo/sdk";

import { capitalized } from "~/lib/capitalized";
import { formatCount, formatCounted, type Noun } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { runLook, stepLook, waitingSubFlowOf } from "~/lib/run-look";
import { type RunLook, statusLook } from "~/lib/run-status";
import { type VariantColour, variantColourOf } from "~/lib/variant-colour";

export type RunVariant = NonNullable<TaskRunStep["variants"]>[number];

type Join = TaskRunStep["join"];

export type VariantLine = {
  seq: number | null;
  rank: number;
  label: string;
  note: string;
  look: RunLook | null;
  colour: VariantColour | null;
  target: StepTarget | null;
  live: boolean;
  at: string | null;
  failure: string | null;
};

const VARIANT: Noun = { one: "variant", other: "variants" };

const PART: Noun = { one: "part", other: "parts" };

const BUDGET_REACHED = messageOf("FLOW_STEP.BUDGET_REACHED").text;

export function lastRoundOf({
  stepRuns,
}: Pick<StepWithRuns, "stepRuns">): readonly StepRun[] {
  const round = stepRuns.at(-1)?.round;
  return stepRuns.filter((stepRun) => stepRun.round === round);
}

export function variantsOf(step: StepWithRuns): readonly RunVariant[] | null {
  return lastRoundOf(step).at(0)?.variants ?? null;
}

export function variantMarkOf(
  { status, kept, budgetReached, failure }: RunVariant,
  sub: SubFlowRun | null = null,
): string {
  if (kept !== null) return kept === "kept" ? "kept" : "not kept";
  if (budgetReached) return BUDGET_REACHED;
  if (status === "success") return "done";
  if (status === null && failure === null) return "queued";
  const shown = status ?? "failed";
  const waiting = waitingSubFlowOf([{ status: shown, sub }]);
  const look = waiting === null ? statusLook(shown) : runLook(waiting.sub);
  return look.label.toLowerCase();
}

function variantLook(
  { status, budgetReached, failure }: RunVariant,
  sub: SubFlowRun | null,
): RunLook {
  if (budgetReached) {
    return { ...statusLook("failed"), label: capitalized(BUDGET_REACHED) };
  }
  if (status !== null) return stepLook({ status, sub });
  return statusLook(failure === null ? null : "failed");
}

function variantState(variant: RunVariant, look: RunLook): string {
  if (variant.kept !== null || variant.budgetReached) {
    return variantMarkOf(variant);
  }
  if (variant.status === null && variant.failure === null) {
    return "queued, starts from the same point";
  }
  return variant.status === "success" ? "changes set aside" : look.label;
}

export function variantDotOf({ kept, rank }: RunVariant): VariantColour | null {
  return kept === null ? null : variantColourOf(rank);
}

function laneNounOf(join: Join): Noun {
  return join === "all" ? PART : VARIANT;
}

export function variantCountOf(
  variants: readonly RunVariant[],
  join: Join,
): string {
  return formatCounted(variants.length, laneNounOf(join));
}

export function variantPlaceOf(variants: readonly RunVariant[]): string | null {
  const playing = variants.find(({ status }) => status === "running");
  return playing === undefined
    ? null
    : `${formatCount(playing.rank)} of ${formatCount(variants.length)}`;
}

export function variantLines(
  step: StepWithRuns,
  subFlows: ReadonlyMap<number, SubFlowRun>,
): VariantLine[] | null {
  return (
    variantsOf(step)?.map((variant) => {
      const played = step.stepRuns.find(({ seq }) => seq === variant.seq);
      const sub =
        variant.seq === null ? null : (subFlows.get(variant.seq) ?? null);
      const look = variantLook(variant, sub);
      return {
        seq: variant.seq,
        rank: variant.rank,
        label: variant.label,
        note: [
          variant.skill === null ? null : `skill /${variant.skill}`,
          variant.model,
          variantState(variant, look),
        ]
          .filter((part) => part !== null)
          .join(" · "),
        look: variant.kept === null ? look : null,
        colour: variantDotOf(variant),
        target: played?.target ?? null,
        live: look.glyph === "working",
        at: played === undefined ? null : (played.endedAt ?? played.startedAt),
        failure: variant.failure,
      };
    }) ?? null
  );
}

export function joinOf(step: StepWithRuns): Join {
  return lastRoundOf(step).at(0)?.join ?? null;
}

export function variantPlaying(step: StepWithRuns): string | null {
  const variants = variantsOf(step);
  const place = variants === null ? null : variantPlaceOf(variants);
  return place === null ? null : `${laneNounOf(joinOf(step)).one} ${place}`;
}
