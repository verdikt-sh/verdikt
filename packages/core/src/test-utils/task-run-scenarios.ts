import { rm } from "node:fs/promises";

import { ProcessService } from "@repo/core/modules/process/process.service";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  type TaskState,
  TaskService,
} from "@repo/core/modules/task/task.service";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import type { PortCalls } from "@repo/core/test-utils/port-calls";
import { portFailures } from "@repo/core/test-utils/port-failures";
import { ENDED } from "@repo/core/test-utils/port-orders";
import type {
  PlayedScenario,
  Sabotage,
  ServiceLaw,
  ServiceScenario,
} from "@repo/core/test-utils/service-player";
import {
  LATER_SESSION,
  newSession,
  openSession,
  openTaskRun,
  quiet,
  SCRIPT_NAMES,
  startTaskRunAgain,
  TASK,
  type TaskRunOperation,
  type TaskRunStart,
  type TaskRunWorld,
  turn,
} from "@repo/core/test-utils/task-run-testing";

interface Standing {
  state: TaskState;
  archived: boolean;
  sessionsOn: number;
  claudeLive: boolean;
  scriptsLive: boolean;
  left: readonly string[];
  runs: Readonly<Record<string, string>>;
  worktree: string;
}

export interface TaskRunSeen {
  known: boolean;
  allEnded: boolean;
  atOnce: Standing;
  afterAStart: Standing;
  runsAgain: string;
  saidToStay: boolean;
  turnedOff: Standing | null;
}

const UNCONFIRMED = "process could not be confirmed gone";
const DONE = "running again";

function runsNothing({ claudeLive, scriptsLive, left }: Standing): boolean {
  return !claudeLive && !scriptsLive && left.length === 0;
}

function isOff({ state, archived }: Standing): boolean {
  return state === "off" || archived;
}

export const TASK_RUN_LAWS: readonly ServiceLaw<TaskRunSeen>[] = [
  {
    id: "a-task-that-is-off-runs-nothing",
    statement:
      "a task that is off or archived has no claude, no script and no process left by one",
    authority:
      'ADR-0049 "A task that is off runs nothing", "nothing `teardown` starts may stay on a task that is off"; task GLOSSARY "off, with nothing running and its worktree and branch kept"',
    offence: ({ known, allEnded, saidToStay, atOnce, turnedOff }) => {
      const judged = [
        ...(allEnded && known && !saidToStay ? [atOnce] : []),
        turnedOff,
      ].filter((standing) => standing !== null);
      const running = judged.filter(
        (standing) => isOff(standing) && !runsNothing(standing),
      );
      return running.length > 0 ? running : null;
    },
  },
  {
    id: "the-sessions-of-a-task-off-are-off",
    statement: "no session of a task that is off or archived is on",
    authority:
      'task GLOSSARY "A task turned off has `SessionService` turn its sessions off and reap them", "stays off, with its sessions off, until the user restores it"',
    offence: ({ known, allEnded, atOnce, afterAStart, turnedOff }) => {
      const judged = [
        ...(allEnded && known ? [atOnce] : []),
        ...(known ? [afterAStart] : []),
        turnedOff,
      ].filter((standing) => standing !== null);
      const on = judged.filter(
        (standing) => isOff(standing) && standing.sessionsOn > 0,
      );
      return on.length > 0 ? on : null;
    },
  },
  {
    id: "a-start-leaves-every-task-off",
    statement:
      "after Verdikt starts, the task is off, runs nothing, and no script of it reads as running",
    authority:
      'ADR-0193 "When Verdikt starts, every task left on is turned off", "no process of a task outlives the host"; script GLOSSARY "The script failure of a run the host was still running when it stopped"',
    offence: ({ known, afterAStart }) => {
      const stuck = Object.values(afterAStart.runs).some(
        (status) => status === "running" || status === "starting",
      );
      return known &&
        (!isOff(afterAStart) || !runsNothing(afterAStart) || stuck)
        ? afterAStart
        : null;
    },
  },
  {
    id: "the-task-runs-again-when-turned-on",
    statement:
      "once nothing fails any more, a task that is not archived is turned on: its launch passes and a new session of it runs claude",
    authority:
      'ADR-0049 "a task\'s turns apply one at a time"; ADR-0193 "each offers one turn"',
    offence: ({ known, afterAStart, runsAgain }) =>
      known &&
      !afterAStart.archived &&
      afterAStart.worktree === "ready" &&
      runsAgain !== DONE
        ? runsAgain
        : null,
  },
  {
    id: "a-worktree-is-ready-or-says-why",
    statement:
      "after the next start, the worktree of a task is ready or reads failed, never still being made",
    authority:
      'worktree GLOSSARY "Where the making of a task\'s worktree stands: creating, ready or failed", with the failure `interrupted`',
    offence: ({ known, afterAStart: { archived, worktree } }) =>
      known && !archived && worktree !== "ready" && worktree !== "failed"
        ? worktree
        : null,
  },
];

async function standingOf({ bed, first }: TaskRunWorld): Promise<Standing> {
  const { module } = bed;
  const tasks = module.get(TaskService);
  const processes = module.get(ProcessService);
  const views = module.get(ScriptViewService);
  const sessions = (await module.get(SessionService).forTasks([TASK])).get(
    TASK,
  );
  const runs: Record<string, string> = {};
  for (const script of SCRIPT_NAMES) {
    const run = await views.knownRunOf(`${TASK}:${script}`);
    runs[script] = run?.status ?? "none";
  }
  return {
    state: await tasks.stateOf(TASK),
    archived: await tasks.isArchived(TASK),
    sessionsOn: (sessions ?? []).filter(({ state }) => state === "on").length,
    claudeLive: (sessions ?? []).some(({ id }) =>
      processes.isOwnerLive({ kind: "session", id }),
    ),
    scriptsLive: processes.isOwnerLive({ kind: "worktree", id: TASK }),
    left: first.processes.rows
      .filter(({ pid }) => pid !== first.processes.selfPid())
      .map(({ pid }) => String(pid)),
    runs,
    worktree:
      (await module.get(WorktreeService).forTasks([TASK])).get(TASK)?.status ??
      "none",
  };
}

async function runAgain(world: TaskRunWorld): Promise<string> {
  try {
    await turn(world, { state: "on" });
    await quiet();
    await newSession(world, LATER_SESSION);
    await openSession(world, LATER_SESSION);
    await quiet();
    const { claudeLive, runs } = await standingOf(world);
    return claudeLive && runs.launch === "passed"
      ? DONE
      : `claude live: ${String(claudeLive)}, launch: ${String(runs.launch)}`;
  } catch (error) {
    return String(error);
  }
}

async function observe(
  world: TaskRunWorld,
  played: PlayedScenario,
): Promise<TaskRunSeen> {
  await quiet();
  if (played.stopped) await startTaskRunAgain(world, played);
  const saidToStay = world.first.logger.messages("warn").includes(UNCONFIRMED);
  const known =
    (await world.bed.module.get(TaskService).ownerOf(TASK)) !== null;
  const atOnce = await standingOf(world);
  if (!played.stopped) await startTaskRunAgain(world, played);
  const afterAStart = await standingOf(world);
  const canRun =
    known && !afterAStart.archived && afterAStart.worktree === "ready";
  const runsAgain = canRun ? await runAgain(world) : "not asked";
  let turnedOff: Standing | null = null;
  if (canRun) {
    await turn(world, { state: "off" });
    await quiet();
    turnedOff = await standingOf(world);
  }
  return {
    known,
    allEnded: Object.values(played.outcomes).every(
      (outcome) => outcome === ENDED,
    ),
    atOnce,
    afterAStart,
    runsAgain,
    saidToStay,
    turnedOff,
  };
}

function control(ports: PortCalls, { bed }: TaskRunWorld): void {
  ports.watchModule(bed.module);
}

export const REAPS_NO_SESSION: Sabotage<TaskRunWorld> = {
  name: "a turn off that leaves its sessions as they are",
  mode: "orders",
  laws: [
    "a-task-that-is-off-runs-nothing",
    "the-sessions-of-a-task-off-are-off",
  ],
  apply: ({ bed }) => {
    bed.module.get(SessionService).turnOffAll = () => Promise.resolve();
  },
};

export function taskRunScenario(
  start: TaskRunStart,
  {
    operations,
    sabotages = [],
  }: {
    operations: readonly TaskRunOperation[];
    sabotages?: readonly Sabotage<TaskRunWorld>[];
  },
): ServiceScenario<TaskRunWorld, TaskRunSeen> {
  return {
    name: `a task ${start} while ${operations.map(({ name }) => name).join(" and ")}`,
    owns: [
      "packages/core/src/modules/script/services/script-turn/script-turn.service.ts",
      "packages/core/src/modules/script/script.service.ts",
      "packages/core/src/modules/session/session.service.ts",
      "packages/core/src/modules/terminal/terminal.service.ts",
    ],
    laws: TASK_RUN_LAWS,
    limits:
      "One Personal task whose two scripts are trusted and each leave one process, on SQLite in one process. The processes, the terminals, Git and the disk are the fakes; a process signalled ends at once, and none outlives a host that stopped. A process the host logs as one it could not confirm gone, since the process table could not be read, is not judged. Verdikt has no command that deletes a task, so none is played.",
    modes: ["orders", "faults"],
    open: () => openTaskRun(start),
    control,
    operations: Object.fromEntries(
      operations.map(({ name, run }) => [name, run]),
    ),
    failures: portFailures,
    stops: true,
    observe,
    close: async ({ bed, top }) => {
      await bed.module.get(TerminalService).closeAll();
      await bed.module.close();
      await rm(top, { recursive: true, force: true });
    },
    sabotages,
  };
}
