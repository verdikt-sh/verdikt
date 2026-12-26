import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FILE_WATCHER_PORT } from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { FLOW_DISK_PORT } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GIT_PORT } from "@repo/core/modules/git/adapters/git/git.port";
import { HOOK_RECEIVER_PORT } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import {
  SESSION_DB,
  type SessionDb,
} from "@repo/core/modules/session/database/session.tables";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SKILL_DISK_PORT } from "@repo/core/modules/skill/adapters/skill-disk/skill-disk.port";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { VARIANT_DISK_PORT } from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { WORKTREE_DISK_PORT } from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { portFailures } from "@repo/core/test-utils/port-failures";
import { fileDatabase } from "@repo/core/test-utils/script-testing";
import type {
  PlayedScenario,
  ServiceLaw,
  ServiceScenario,
} from "@repo/core/test-utils/service-player";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";

export interface FlowWorld {
  flow: StartedFlow;
  first: FlowBed;
  bed: TaskCreationBed;
  top: string;
  startedAgainAt: Date | null;
}

interface SeenStep {
  seq: number;
  step: string;
  status: string;
  hasSession: boolean;
  exists: boolean;
  startedSince: boolean;
  asked: boolean;
}

interface SeenRun {
  id: string;
  status: string;
  paused: boolean;
  parent: string | null;
  asks: string | null;
  steps: SeenStep[];
}

export interface FlowSeen {
  sessions: number;
  atOnce: readonly SeenRun[];
  afterwards: readonly SeenRun[];
  stopped: boolean;
  outcomes: PlayedScenario["outcomes"];
}

export const FLOW_TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const CHECK = "#!/bin/sh\nexit 0\n";
const MOVES = 10;
const LATER_MS = 3_600_000;

const FLOWS = {
  skill: `steps:
  - skill: implement
  - skill: review
`,
  script: `steps:
  - skill: implement
  - run: ./scripts/check.sh
`,
  lanes: `steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: |
      api
      web
    workspace: own
  - merge: all
`,
  child: `steps:
  - skill: implement
  - flow: /final
`,
  resolve: `steps:
  - run: ./scripts/check.sh
    id: parts
    foreach: |
      api
      web
    workspace: own
  - merge: all
`,
  final: `steps:
  - skill: review
`,
};

export type StartedFlow = Exclude<keyof typeof FLOWS, "final">;

export const STEP_START_LAWS: readonly ServiceLaw<FlowSeen>[] = [
  {
    id: "no-step-names-a-session-that-does-not-exist",
    statement:
      "after the next start, a step run holds the session it plays in, or none when it could not be created",
    authority:
      'ADR-0240: "A next step whose session cannot be created is therefore kept, failed", "Start-up still takes back a step the app left before its session was created"',
    offence: ({ atOnce }) =>
      someOf(
        atOnce.flatMap(({ id, steps }) =>
          steps
            .filter(({ hasSession, exists }) => hasSession && !exists)
            .map((step) => ({ run: id, ...step })),
        ),
      ),
  },
  {
    id: "no-run-says-it-runs-when-nothing-does",
    statement:
      "after the next start, no step is running with no process: its run waits or is interrupted, unless a step started since, git work was asked again or a child run plays",
    authority:
      'ADR-0216: "At start-up, a step found running with no process is Interrupted"; ADR-0202: "a run still `running` whose current step\'s session has no live claude becomes `interrupted`"',
    offence: ({ atOnce, stopped }) =>
      stopped
        ? someOf(
            atOnce.filter(
              (run) =>
                run.status === "running" &&
                run.asks === null &&
                !run.steps.some(({ startedSince }) => startedSince) &&
                !atOnce.some(({ parent }) => parent === run.id),
            ),
          )
        : null,
  },
  {
    id: "the-user-can-always-go-on",
    statement:
      "with Next step, Retry and, in a held resolve session, a prompt, the user gets the asked step to run, each session it plays in existing",
    authority:
      'ADR-0216: "Its run waits with Retry and Skip"; ADR-0240: "Retry starts that step, and not the one before it"; ADR-0226: "the step is held: Resolve in a session lets a person finish in that session"',
    offence: ({ afterwards }) => {
      const parent = afterwards.find((run) => run.parent === null);
      const moved = parent?.steps.some(({ asked }) => asked) === true;
      const isFine = afterwards.every(
        ({ parent: of, status, steps }) =>
          (of !== null && status === "canceled") ||
          (status === "running" &&
            steps.every(({ hasSession, exists }) => exists || !hasSession)),
      );
      return moved && isFine ? null : afterwards;
    },
  },
  {
    id: "a-flow-step-has-one-child-run-at-a-time",
    statement: "a flow step has at most one child run that is not over",
    authority:
      'flow GLOSSARY "Child run"; ADR-0210: "its step runs a child run"',
    offence: ({ afterwards }) => {
      const children = afterwards.filter(
        ({ parent, status }) =>
          parent !== null && status !== "canceled" && status !== "success",
      );
      return children.length > 1 ? children : null;
    },
  },
];

export function someOf<Item>(items: readonly Item[]): readonly Item[] | null {
  return items.length === 0 ? null : items;
}

function runsOf({ bed }: FlowWorld): FlowRunRepositoryPort {
  return bed.module.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
}

export async function storedRunsOf(
  world: FlowWorld,
): Promise<FlowRunAggregate[]> {
  const rows = await world.bed.module
    .get<symbol, FlowDb>(FLOW_DB)
    .selectFrom("flow_run")
    .select("id")
    .orderBy("id")
    .execute();
  const runs = await Promise.all(
    rows.map(({ id }) => runsOf(world).getById(id)),
  );
  return runs.flatMap((run) => (run === null ? [] : [run]));
}

function hasStartedSince(
  { lastStartedAt }: StepRunEntity,
  since: Date | null,
): boolean {
  return since !== null && lastStartedAt >= since;
}

async function seenRuns(world: FlowWorld): Promise<SeenRun[]> {
  const sessions = world.bed.module.get(SessionService);
  return Promise.all(
    (await storedRunsOf(world)).map(async (run) => ({
      id: run.id,
      status: run.status,
      paused: run.isPaused(),
      parent: run.parent()?.runId ?? null,
      asks: run.variantRequest()?.kind ?? null,
      steps: await Promise.all(
        run.steps.map(async (step) => {
          const { seq, stepId, status, sessionId } = step;
          return {
            seq,
            startedSince: hasStartedSince(step, world.startedAgainAt),
            asked:
              world.flow === "resolve"
                ? run.resolvesAt(seq) !== null && status === "running"
                : seq > 0,
            step: stepId,
            status,
            hasSession: sessionId !== null,
            exists:
              sessionId !== null &&
              (await sessions.titleOf(sessionId)) !== null,
          };
        }),
      ),
    })),
  );
}

async function countedSessions({ bed }: FlowWorld): Promise<number> {
  const rows = await bed.module
    .get<symbol, SessionDb>(SESSION_DB)
    .selectFrom("session")
    .select("id")
    .execute();
  return rows.length;
}

async function settled(world: FlowWorld): Promise<void> {
  let before = "";
  for (let quiet = 0; quiet < 3;) {
    await new Promise((resolve) => setImmediate(resolve));
    const now = JSON.stringify(await seenRuns(world));
    quiet = now === before ? quiet + 1 : 0;
    before = now;
  }
}

function isStillOnTheFirst(run: FlowRunAggregate): boolean {
  return run.parent() === null && run.currentStep()?.seq === 0;
}

async function lanesEnd(
  { bed }: FlowWorld,
  run: FlowRunAggregate,
): Promise<void> {
  for (const { seq } of run.runningLanes()) {
    await bed.module.get(FlowService).scriptStepEnded({
      runId: run.id,
      seq,
      status: "success",
      outputs: {},
    });
  }
}

async function lanesWrite({ bed }: FlowWorld): Promise<void> {
  const lanes = await bed.module.get(WorktreeService).lanesOfTask(FLOW_TASK);
  for (const lane of lanes) {
    bed.git.filesOf(lane.path).set("app.ts", `${lane.name}\n`);
  }
}

async function firstLaneEnds(world: FlowWorld): Promise<void> {
  await lanesWrite(world);
  const [run] = await storedRunsOf(world);
  await world.bed.module.get(FlowService).scriptStepEnded({
    runId: run?.id ?? "",
    seq: 1,
    status: "success",
    outputs: {},
  });
  await settled(world);
}

export async function lastLaneEnds(world: FlowWorld): Promise<void> {
  const [run] = await storedRunsOf(world);
  if (run !== undefined) await lanesEnd(world, run);
}

async function userMoves(world: FlowWorld): Promise<void> {
  const flows = world.bed.module.get(FlowService);
  for (const run of await storedRunsOf(world)) {
    const current = run.currentStep();
    if (current === null || run.isOver() || run.variantRequest() !== null) {
      continue;
    }
    if (world.flow === "resolve" && run.runningLanes().length > 0) {
      await lanesEnd(world, run);
      continue;
    }
    if (
      run.resolvesAt(current.seq) !== null &&
      current.isHeld() &&
      current.sessionId !== null
    ) {
      await flows.workStarted(current.sessionId, current.seq);
    } else if (run.status === "interrupted" || run.path().stop() !== null) {
      await flows.rerunStep({ runId: run.id, seq: current.seq });
    } else if (
      current.sessionId !== null &&
      (run.status === "waiting" || isStillOnTheFirst(run))
    ) {
      await flows.next({ sessionId: current.sessionId, fromStep: current.seq });
    }
  }
}

function sharedWith({ module }: FlowBed) {
  return [
    GIT_PORT,
    WORKTREE_DISK_PORT,
    FILE_WATCHER_PORT,
    FLOW_DISK_PORT,
    SKILL_DISK_PORT,
    HOOK_RECEIVER_PORT,
    VARIANT_DISK_PORT,
  ].map((provide) => ({
    provide,
    useValue: module.get<symbol, unknown>(provide, { strict: false }),
  }));
}

async function startAgain(
  world: FlowWorld,
  { stopped, startAgain: resume }: PlayedScenario,
): Promise<void> {
  if (!stopped) await world.bed.module.close();
  await resume();
  const bed = await bootTaskCreation({
    dialect: fileDatabase(join(world.top, "app.db")),
    imports: [CoreVariantModule],
    overrides: sharedWith(world.first),
    init: false,
  });
  bed.clock.advance(LATER_MS);
  const startedAgainAt = bed.clock.now();
  await bed.module.init();
  Object.assign(world, { startedAgainAt });
  Object.assign(world, { bed });
  await settled(world);
}

async function open(flow: StartedFlow): Promise<FlowWorld> {
  const top = await realpath(await mkdtemp(join(tmpdir(), "verdikt-flows-")));
  const first = await bootFlows({
    dialect: fileDatabase(join(top, "app.db")),
  });
  first.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
    { folder: "implement", text: "" },
    { folder: "review", text: "" },
  ]);
  first.flowDisk.put(
    `${FLOW_BED_ROOT}/.verdikt/flows`,
    Object.entries(FLOWS).map(([name, text]) => ({ name, text })),
  );
  first.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/check.sh": CHECK });
  const trust = first.module.get(TrustService);
  await trust.approve({
    root: FLOW_BED_ROOT,
    script: "scripts/check.sh",
    content: CHECK,
    fingerprint: trust.fingerprintOf(CHECK),
  });
  await createFlowTask(first, {
    inputs: null,
    from: "base",
    startRef: null,
    orgId: null,
    id: FLOW_TASK,
    prompt: `/${flow}`,
    session: firstSessionOf(FLOW_TASK, { model: "opus", effort: "high" }),
  });
  const world = { flow, first, bed: first, top, startedAgainAt: null };
  await settled(world);
  if (flow === "resolve") await firstLaneEnds(world);
  return world;
}

export async function nextStep(world: FlowWorld): Promise<void> {
  await world.bed.module
    .get(FlowService)
    .next({ sessionId: firstSessionOf(FLOW_TASK).id, fromStep: 0 });
}

async function observe(
  world: FlowWorld,
  played: PlayedScenario,
): Promise<FlowSeen> {
  if (played.mode === "faults") {
    await startAgain(world, played);
  } else {
    await settled(world);
  }
  const atOnce = await seenRuns(world);
  const sessions = await countedSessions(world);
  if (played.mode === "faults") {
    for (let move = 0; move < MOVES; move += 1) {
      const runs = await seenRuns(world);
      if (
        runs.every(({ status }) => status === "running") &&
        runs.some(({ steps }) => steps.some(({ asked }) => asked))
      ) {
        break;
      }
      world.bed.clock.advance(1000);
      await userMoves(world);
      await settled(world);
    }
  }
  return {
    sessions,
    atOnce,
    afterwards: await seenRuns(world),
    stopped: played.stopped,
    outcomes: played.outcomes,
  };
}

async function close({ bed, top }: FlowWorld): Promise<void> {
  await bed.module.close();
  await rm(top, { recursive: true, force: true });
}

const OWNS = [
  "packages/core/src/modules/flow/services/flow-script-step/flow-script-step.service.ts",
  "packages/core/src/modules/flow/services/flow-run-recovery/flow-run-recovery.service.ts",
  "packages/core/src/modules/flow/services/sub-flow/sub-flow.service.ts",
];

export function stepStartScenario(
  flow: StartedFlow,
): ServiceScenario<FlowWorld, FlowSeen> {
  return {
    name:
      flow === "resolve"
        ? "a resolve session starting once the last lane ends"
        : `a ${flow} step starting on Next step`,
    owns: OWNS,
    laws: STEP_START_LAWS,
    limits:
      "One task and one flow, on SQLite in one process; git, the disks and Claude Code are the fakes, and no claude is ever live, so a session the app opened is found gone at the next start.",
    modes: ["faults"],
    open: () => open(flow),
    control: (ports, { bed }) => {
      ports.watchModule(bed.module);
    },
    operations: flow === "resolve" ? { end: lastLaneEnds } : { next: nextStep },
    failures: portFailures,
    stops: true,
    observe,
    close,
    sabotages: [],
  };
}
