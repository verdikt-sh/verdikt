import type {
  AgentName,
  SubFlowRun,
  Task,
  TaskRun,
  TaskRunStep,
} from "@repo/sdk";

import type { RunRowKey, StepRowKey } from "~/features/sidebar/lib/row-keys";
import { type AgentLabel, agentLabel } from "~/lib/agent";
import { STEP } from "~/lib/flow-node";
import { formatCounted } from "~/lib/format";
import { runNumberLabel } from "~/lib/run-again";

export type RunLine = {
  step: TaskRunStep;
  label: string | null;
  kept: boolean;
};

export type RowRun = Pick<
  TaskRun,
  "runId" | "taskId" | "agent" | "keptFrom" | "stop"
> & {
  steps: readonly TaskRunStep[];
  on: boolean;
  sessions: readonly Task["sessions"][number][];
};

export type RowPosition = {
  parent: RunRowKey | StepRowKey;
  level: 3 | 4;
  taskId: string;
  taskOff: boolean;
  setSize: number;
  posInSet: number;
};

export type SubShown = {
  expanded: ReadonlySet<string>;
  folded: ReadonlySet<string>;
  open: string | null;
};

export function runLinesOf(run: Pick<RowRun, "steps" | "keptFrom">): RunLine[] {
  const lines: RunLine[] = [];
  let kept: TaskRunStep[] = [];
  const fold = (): void => {
    const [first] = kept;
    if (first !== undefined) {
      const from =
        run.keptFrom === null ? "an earlier run" : runNumberLabel(run.keptFrom);
      lines.push({
        step: first,
        label:
          kept.length === 1
            ? null
            : `${formatCounted(kept.length, STEP)} from ${from}`,
        kept: true,
      });
    }
    kept = [];
  };
  for (const step of run.steps) {
    const last = lines.at(-1)?.step;
    if (
      step.variants !== null &&
      last?.variants !== null &&
      last?.stepId === step.stepId
    ) {
      continue;
    }
    if (step.kept) {
      kept.push(step);
    } else {
      fold();
      lines.push({ step, label: null, kept: false });
    }
  }
  fold();
  return lines;
}

export function subStepsOf(
  sub: SubFlowRun,
): Pick<RowRun, "runId" | "keptFrom" | "steps"> {
  return {
    runId: sub.runId,
    keptFrom: null,
    steps: sub.steps.map((subStep) => ({ ...subStep, sub: null })),
  };
}

export function agentShown(
  run: Pick<TaskRun, "agent">,
  step: { agent: AgentName | null },
): AgentLabel | null {
  return step.agent === null || step.agent === run.agent
    ? null
    : agentLabel(step.agent);
}
