import { shellWord } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import type {
  LaneMerge,
  MergeConflict,
  RunMerge,
  UnmarkedConflict,
} from "@repo/sdk";

export interface RunNeed {
  readonly text: string;
  readonly command: string | null;
}

export interface OpenMerge {
  readonly stepId: string;
  readonly runId: string;
  readonly conflict: MergeConflict;
  readonly merge: RunMerge;
}

const HELD_BY_ITS_AGENT: ReadonlyMap<string, string> = new Map([
  ["markers", "The agent left conflict markers in the files."],
  ["agent", "The agent stopped before the conflict was resolved."],
]);

function laneOf({ merge, conflict }: OpenMerge): LaneMerge | null {
  return merge.lanes.find(({ lane }) => lane === conflict.lane) ?? null;
}

function versionsOf({ versions, edited }: UnmarkedConflict): string {
  if (versions === null) {
    return "as-is";
  }
  return ["before", "lane", ...(edited ? ["as-is"] : [])].join("|");
}

function leaveOut({ stepId, runId, conflict }: OpenMerge): string {
  return `verdikt run leave-out ${stepId} ${shellWord(conflict.lane)} --run ${shortIdOf(runId)}`;
}

function chooseVersion(open: OpenMerge, conflict: UnmarkedConflict): string {
  return `verdikt run choose-version ${open.stepId} ${shellWord(open.conflict.lane)} ${shellWord(conflict.path)} <${versionsOf(conflict)}> --run ${shortIdOf(open.runId)}`;
}

export function mergeNeed(open: OpenMerge): RunNeed | null {
  const { merge, conflict } = open;
  if (merge.phase !== "held") {
    return null;
  }
  if (merge.failure === "choice") {
    const waiting =
      laneOf(open)?.unmarked.filter(({ chosen }) => chosen === null) ?? [];
    const [first = null] = waiting;
    return {
      text: `Git could not combine ${waiting.flatMap(({ names }) => names).join(", ")} of "${conflict.lane}": a version of each has to be chosen.`,
      command: first === null ? leaveOut(open) : chooseVersion(open, first),
    };
  }
  const why = HELD_BY_ITS_AGENT.get(merge.failure ?? "") ?? null;
  if (why === null) {
    return null;
  }
  const sessionId = merge.agent?.sessionId ?? null;
  return {
    text: [
      why,
      ...(sessionId === null
        ? []
        : [
            `${merge.agent?.runsOnce === true ? "Resolve it in the files, then go on from its session" : "Resolve it in its session"}: verdikt session screen ${shortIdOf(sessionId)}`,
          ]),
      `Or leave "${conflict.lane}" out.`,
    ].join(" "),
    command: leaveOut(open),
  };
}

export function mergeText(open: OpenMerge): string {
  const { merge, conflict } = open;
  const paths = laneOf(open)?.paths ?? [];
  const need = mergeNeed(open);
  const state =
    merge.phase === "resolving"
      ? "An agent resolves it."
      : `The merge is ${merge.phase}.`;
  return [
    `Merging "${conflict.lane}" in the step "${open.stepId}" of the run ${shortIdOf(open.runId)} left in conflict:`,
    ...paths.map((path) => `  ${path}`),
    ...(need === null
      ? [state]
      : [
          need.text,
          ...(need.command === null ? [] : [`Next: ${need.command}`]),
        ]),
  ].join("\n");
}
