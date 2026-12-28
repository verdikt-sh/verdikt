import type {
  LaneMerge,
  MergeAgent,
  RunLane,
  RunMerge,
  StepsOfRunRead,
  StepWithRuns,
  TaskRun,
} from "@repo/sdk";

import { messageText } from "~/lib/message-text";
import type { MessageCode } from "~/lib/messages";

type MergeFailure = NonNullable<RunMerge["failure"]>;

export type StepLane = { worktree: string; name: string; does: string };

type PlayedLane = RunLane & { ended: boolean };

export const LANE_OUTCOMES = {
  merged: "merged",
  conflict: "conflict",
  "left-out": "left out",
} as const satisfies Record<LaneMerge["outcome"], string>;

export const LANES_CLOSED =
  "The lane worktrees are deleted; their uncommitted work is kept until the task is archived.";

const MERGE_FAILURES = {
  conflict: "FLOW_STEP.MERGE_CONFLICT",
  git: "FLOW_STEP.MERGE_FAILED",
  markers: "FLOW_STEP.MERGE_MARKERS",
  agent: "FLOW_STEP.MERGE_AGENT_FAILED",
  documents: "FLOW_STEP.MERGE_DOCUMENTS",
  choice: "FLOW_STEP.MERGE_CHOICE",
} as const satisfies Record<MergeFailure, MessageCode>;

const ONE_RUN_FAILURES = {
  markers: "FLOW_STEP.MERGE_MARKERS_ONE_RUN",
  agent: "FLOW_STEP.MERGE_AGENT_FAILED_ONE_RUN",
} as const satisfies Partial<Record<MergeFailure, MessageCode>>;

export function mergeFailureText(
  failure: MergeFailure,
  agent: Pick<MergeAgent, "runsOnce"> | null = null,
): string {
  return messageText(
    agent?.runsOnce === true && heldOnAgent(failure)
      ? ONE_RUN_FAILURES[failure]
      : MERGE_FAILURES[failure],
  );
}

export function heldOnAgent(
  failure: RunMerge["failure"],
): failure is "markers" | "agent" {
  return failure === "markers" || failure === "agent";
}

export function failureAt(
  steps: StepsOfRunRead,
  { seq, attempt }: { seq: number; attempt: number },
): string | null {
  const played = steps?.steps
    .flatMap(({ stepRuns }) => stepRuns)
    .find((stepRun) => stepRun.seq === seq);
  return (
    played?.attempts.find((one) => one.attempt === attempt)?.failure ?? null
  );
}

export function laneAt(steps: StepsOfRunRead, seq: number): PlayedLane | null {
  const played = steps?.steps
    .flatMap(({ stepRuns }) => stepRuns)
    .find((stepRun) => stepRun.seq === seq);
  if (played?.lane === undefined || played.lane === null) {
    return null;
  }
  return { ...played.lane, ended: played.endedAt !== null };
}

function laneDoes(step: StepWithRuns, skill: string | null): string {
  if (skill !== null) return `skill /${skill}`;
  return step.session === null ? step.does : `skill /${step.does}`;
}

export function hasLaneWorktrees({ steps }: Pick<TaskRun, "steps">): boolean {
  return steps.some(({ lane, sub }) =>
    [lane, ...(sub?.steps ?? []).map((step) => step.lane)].some(
      (one) => (one?.worktree ?? null) !== null,
    ),
  );
}

export function lanesOf(step: StepWithRuns): StepLane[] {
  return step.stepRuns.flatMap(({ seq, lane, item, variants }) => {
    if (lane === null) return [];
    const name = item?.label ?? step.id;
    const skill =
      variants?.find((variant) => variant.seq === seq)?.skill ?? null;
    return [
      {
        worktree: lane.worktree ?? name,
        name,
        does: laneDoes(step, skill),
      },
    ];
  });
}
