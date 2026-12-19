import type {
  OutputRefreshAnswer,
  OutputTone,
  StepOutput,
  StepWithRuns,
  TaskRun,
} from "@repo/sdk";

import type { Noun } from "~/lib/format";
import type { MessageCode } from "~/lib/messages";

export type OutputChipEntry = {
  runId: string;
  seq: number;
  stepId: string;
  stepIndex: number;
  output: StepOutput;
};

type RefreshFailure = Extract<
  OutputRefreshAnswer,
  { kind: "failed" }
>["reason"];

const LABEL_MAX = 32;

export const MORE_OUTPUTS: Noun = {
  one: "more output",
  other: "more outputs",
};

export const OUTPUT_TONE_CLASSES: Record<OutputTone, string> = {
  ok: "text-success",
  warn: "text-warning",
  bad: "text-destructive",
  neutral: "text-muted-foreground",
};

export const OUTPUT_TONE_LABELS: Record<OutputTone, string> = {
  ok: "Good",
  warn: "Needs a look",
  bad: "Failing",
  neutral: "Neutral",
};

export const REFRESH_FAILURE_CODES: Record<RefreshFailure, MessageCode> = {
  changed: "OUTPUT.CHANGED",
  untrusted: "OUTPUT.UNTRUSTED",
  "no-worktree": "OUTPUT.NO_WORKTREE",
  "timed-out": "OUTPUT.TIMED_OUT",
  "too-big": "OUTPUT.TOO_BIG",
  exited: "OUTPUT.EXITED",
  invalid: "OUTPUT.INVALID",
};

export function outputEntryKey(entry: OutputChipEntry): string {
  return `${String(entry.seq)}:${entry.output.key}`;
}

function cut(text: string): string {
  return text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1)}…` : text;
}

function parsedUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

export function outputLink({ type, value }: StepOutput): string | null {
  if (type !== "url") return null;
  const url = parsedUrl(value.trim());
  return url !== null && (url.protocol === "https:" || url.protocol === "http:")
    ? url.href
    : null;
}

function urlLabel(value: string): string {
  const url = parsedUrl(value.trim());
  if (url === null) return value.trim();
  return `${url.host}${url.pathname}`.replace(/\/+$/u, "");
}

export function outputLabel({ type, value }: StepOutput): string {
  if (type === "url") return cut(urlLabel(value));
  if (type === "file") return cut(value.trim().split("/").at(-1) ?? value);
  return cut(value.trim().split("\n")[0]?.trim() ?? "");
}

export function shownOutputsOf(run: TaskRun): OutputChipEntry[] {
  return run.outputs
    .filter((output) => output.show)
    .map(({ seq, stepId, stepIndex, ...output }) => ({
      runId: run.runId,
      seq,
      stepId,
      stepIndex,
      output,
    }));
}

export function shownOutputsByTask(
  runs: readonly TaskRun[],
): ReadonlyMap<string, OutputChipEntry[]> {
  const last = new Map<string, TaskRun>();
  for (const run of runs) last.set(run.taskId, run);
  return new Map(
    [...last].map(([taskId, run]) => [taskId, shownOutputsOf(run)]),
  );
}

export function stepOutputsOf({
  runId,
  step,
  stepIndex,
}: {
  runId: string;
  step: StepWithRuns;
  stepIndex: number;
}): OutputChipEntry[] {
  const round = step.stepRuns.at(-1)?.round;
  return step.stepRuns
    .filter((stepRun) => stepRun.round === round)
    .flatMap((stepRun) =>
      stepRun.outputs.map((output) => ({
        runId,
        seq: stepRun.seq,
        stepId: step.id,
        stepIndex,
        output,
      })),
    );
}
