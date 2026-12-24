import { PortService } from "@repo/core/modules/port/port.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptTrustService } from "@repo/core/modules/script/services/script-trust/script-trust.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import {
  taskBedResetOf,
  resetWhenExhaustive,
} from "@repo/core/test-utils/bed-reset";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Observe,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  bootScripts,
  SCRIPT_TEST_WORKTREES,
  type ScriptBed,
  scriptTaskId,
} from "@repo/core/test-utils/script-testing";
import * as fc from "fast-check";
import { afterAll } from "vitest";

type Action = { task: number } & (
  | { kind: "write"; version: number }
  | { kind: "breakFile" }
  | { kind: "run" }
  | { kind: "approve"; sees: "this" | "another" }
  | { kind: "decline" }
  | { kind: "revoke" }
  | { kind: "exit"; code: number }
  | { kind: "stop" }
  | { kind: "turn" }
);

type History = readonly Action[];

const ANOTHER_FINGERPRINT = "f".repeat(64);

const LAWS: Law[] = [
  {
    id: "runs-only-what-is-trusted",
    statement:
      "launch starts only when the bytes in the worktree are trusted at that moment; otherwise it waits, and it asks only for bytes not trusted",
    authority:
      'ADR-0044: "What runs is what was read and approved", "Bytes already approved never ask again, for any task of the repo", "a fingerprint other than the one shown asks again"; trust GLOSSARY "Revoke"',
  },
  {
    id: "one-start-per-ask",
    statement:
      "a process starts when a run starts and never twice for one run: a run under way, a task that is off, a declined or a waiting run start nothing",
    authority:
      'ADR-0049: "launch does not start for a task that is off, whoever asks"; script GLOSSARY "Live run", "Script run"',
  },
  {
    id: "a-stop-fails-the-run",
    statement:
      "a stop fails the run under way as stopped and leaves any other run as it stands",
    authority:
      'script GLOSSARY "Stop": "the script under way included, which fails as stopped"',
  },
  {
    id: "a-run-keeps-its-own-dates",
    statement:
      "a run is dated from its own start to its own end, and one that never started has no start",
    authority:
      'script GLOSSARY "Script run"; apps/web script-end.spec.ts gives no start to a run that failed as unreadable or prepare',
  },
  {
    id: "a-task-keeps-its-ports",
    statement:
      "a task holds no port range until its launch first runs, then the same one for good",
    authority:
      'ADR-0045: "a task whose script waits for the user\'s trust, or was declined, holds no range", "the same one comes back at every claim"',
  },
];

const LIMITS =
  "Two tasks of one repo, calls made one after the other, no teardown.sh: script.service.spec.ts and script-turn.service.spec.ts cover the overlaps, script-runner's restart and the teardown.";

const TASKS = 2;
const VERSIONS = 3;
const TICK_MS = 1000;

const task = fc.nat(TASKS - 1);

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("write" as const),
        task,
        version: fc.nat(VERSIONS - 1),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant("breakFile" as const), task }),
    },
    {
      weight: 5,
      arbitrary: fc.record({ kind: fc.constant("run" as const), task }),
    },
    {
      weight: 5,
      arbitrary: fc.record({
        kind: fc.constant("approve" as const),
        task,
        sees: fc.constantFrom("this" as const, "this", "another"),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant("decline" as const), task }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant("revoke" as const), task }),
    },
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constant("exit" as const),
        task,
        code: fc.constantFrom(0, 3),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({ kind: fc.constant("stop" as const), task }),
    },
    {
      weight: 3,
      arbitrary: fc.record({ kind: fc.constant("turn" as const), task }),
    },
  ),
  { maxLength: 10 },
);

interface RunState {
  status: string;
  failure: string | null;
  exitCode: number | null;
  startedAt: number | null;
  endedAt: number | null;
}

interface ModelTask {
  on: boolean;
  file: number | "absent" | "unreadable";
  run: RunState;
  holdsPorts: boolean;
}

interface World {
  now: number;
  tasks: ModelTask[];
  trusted: Set<number>;
  started: number;
  states: Set<string>;
}

const NOT_STARTED = {
  failure: null,
  exitCode: null,
  startedAt: null,
  endedAt: null,
};

function freshWorld(): World {
  return {
    now: 0,
    tasks: Array.from({ length: TASKS }, () => ({
      on: true,
      file: "absent" as const,
      run: { ...NOT_STARTED, status: "absent" },
      holdsPorts: false,
    })),
    trusted: new Set(),
    started: 0,
    states: new Set(),
  };
}

function isRunning({ run }: ModelTask): boolean {
  return run.status === "running";
}

function startIn(world: World, target: ModelTask): void {
  if (!target.on || target.run.status === "running") return;
  if (target.file === "absent") {
    target.run = { ...NOT_STARTED, status: "absent" };
  } else if (target.file === "unreadable") {
    target.run = {
      ...NOT_STARTED,
      status: "failed",
      failure: "unreadable",
      endedAt: world.now,
    };
    world.states.add("unreadable");
  } else if (world.trusted.has(target.file)) {
    target.run = {
      ...NOT_STARTED,
      status: "running",
      startedAt: world.now,
    };
    target.holdsPorts = true;
    world.started += 1;
    world.states.add("running");
  } else {
    target.run = { ...NOT_STARTED, status: "waiting" };
    world.states.add("waiting");
  }
}

function endIn(
  world: World,
  {
    target,
    failure,
    code,
  }: { target: ModelTask } & {
    failure: string | null;
    code: number | null;
  },
): void {
  if (target.run.status !== "running") return;
  target.run = {
    ...target.run,
    status: failure === null ? "passed" : "failed",
    failure,
    exitCode: code,
    endedAt: world.now,
  };
  world.states.add(failure ?? "passed");
}

const MODEL: Handlers<Action, { world: World; target: ModelTask }, void> = {
  write: ({ target }, { version }) => {
    target.file = version;
  },
  breakFile: ({ target }) => {
    target.file = "unreadable";
  },
  run: ({ world, target }) => {
    startIn(world, target);
  },
  approve: ({ world, target }, { sees }) => {
    if (!target.on || target.run.status !== "waiting") return;
    const approves = sees === "this" && typeof target.file === "number";
    if (approves && typeof target.file === "number") {
      world.trusted.add(target.file);
    }
    startIn(world, target);
    if (!isRunning(target)) return;
    for (const other of world.tasks) {
      if (other !== target && other.run.status === "waiting") {
        startIn(world, other);
        world.states.add("the other task waits for the same trust");
      }
    }
  },
  decline: ({ world, target }) => {
    if (target.run.status !== "waiting") return;
    target.run = { ...NOT_STARTED, status: "declined" };
    world.states.add("declined");
  },
  revoke: ({ world }) => {
    if (world.trusted.size > 0) world.states.add("revoked");
    world.trusted.clear();
  },
  exit: ({ world, target }, { code }) => {
    endIn(world, { target, failure: code === 0 ? null : "exit", code });
  },
  stop: ({ world, target }) => {
    endIn(world, { target, failure: "stopped", code: null });
  },
  turn: ({ world, target }) => {
    if (target.on) {
      endIn(world, { target, failure: "stopped", code: null });
      target.on = false;
      world.states.add("off");
    } else {
      target.on = true;
      startIn(world, target);
    }
  },
};

function shownIn(world: World): Observation[] {
  return [
    ...world.tasks.flatMap(({ run, file, holdsPorts }): Observation[] => [
      {
        checkpoint: "run",
        value: {
          status: run.status,
          asks:
            run.status === "waiting" &&
            typeof file === "number" &&
            !world.trusted.has(file),
        },
      },
      {
        checkpoint: "end",
        value: { failure: run.failure, exitCode: run.exitCode },
      },
      {
        checkpoint: "dates",
        value:
          run.status === "passed" || run.status === "failed"
            ? { startedAt: run.startedAt, endedAt: run.endedAt }
            : null,
      },
      { checkpoint: "ports", value: holdsPorts ? "its own" : "none" },
    ]),
    { checkpoint: "started", value: world.started },
  ];
}

function simulate(history: History): {
  observations: Observation[];
  states: string[];
} {
  const world = freshWorld();
  const observations = history.flatMap((action) => {
    world.now += TICK_MS;
    const target = world.tasks[action.task];
    if (target === undefined) return [];
    dispatch(MODEL, { subject: { world, target }, action });
    return shownIn(world);
  });
  return { observations, states: [...world.states] };
}

interface SharedBed {
  bed: ScriptBed;
  reset: () => Promise<void>;
}

let shared: Promise<SharedBed> | null = null;
let rounds = 0;

async function bootShared(): Promise<SharedBed> {
  const bed = await bootScripts();
  return { bed, reset: await resetWhenExhaustive(() => taskBedResetOf(bed)) };
}

function sharedBed(): Promise<SharedBed> {
  shared ??= bootShared();
  return shared;
}

afterAll(async () => {
  await (await shared)?.bed.module.close();
});

interface LiveTask {
  id: string;
  index: number;
  launch: string;
  on: boolean;
  pid: number | null;
  ports: number | null;
}

interface Stage {
  bed: ScriptBed;
  round: number;
  origin: number;
  tasks: LiveTask[];
}

interface Scene {
  stage: Stage;
  target: LiveTask;
}

function contentOf(stage: Stage, version: number): string {
  return `#!/bin/sh\necho ${String(stage.round)}-${String(version)}\n`;
}

async function quiet({ bed, tasks }: Stage): Promise<void> {
  const watch = bed.module.get(ScriptWatchService);
  await new Promise(setImmediate);
  for (const { id } of tasks) {
    for (const script of ["teardown", "launch"] as const) {
      const key = scriptRunIdOf(id, script);
      while (watch.status(key) === "starting") await watch.changed(key);
    }
  }
}

async function openStage(bed: ScriptBed): Promise<Stage> {
  rounds += 1;
  const round = rounds;
  const stage: Stage = {
    bed,
    round,
    origin: 0,
    tasks: Array.from({ length: TASKS }, (_, place) => {
      const index = round * TASKS + place;
      return {
        id: scriptTaskId(index),
        index,
        launch: bed.launchOf(`${SCRIPT_TEST_WORKTREES}/task-${String(index)}`),
        on: true,
        pid: null,
        ports: null,
      };
    }),
  };
  for (const { index } of stage.tasks) {
    await bed.createTask({ index, title: `Task ${String(index)}` });
  }
  await quiet(stage);
  stage.origin = bed.clock.now().getTime();
  return stage;
}

async function revokeEverything(bed: ScriptBed): Promise<void> {
  for (const { id } of await bed.module.get(RepoService).known()) {
    await bed.module.get(ScriptTrustService).revoke(id);
  }
}

async function closeStage({ bed, tasks }: Stage): Promise<void> {
  for (const { id } of tasks) {
    await bed.service.stop(id);
    await bed.service.decline({ taskId: id, script: "launch" });
  }
  await revokeEverything(bed);
}

type Perform = Handlers<Action, Scene, Promise<unknown>>;

const PERFORM: Perform = {
  write: async ({ stage, target }, { version }) => {
    stage.bed.scripts.write(target.launch, contentOf(stage, version));
  },
  breakFile: async ({ stage, target }) => {
    stage.bed.scripts.link(target.launch);
  },
  run: ({ stage, target }) => stage.bed.service.run(target.id, "launch"),
  approve: async ({ stage, target }, { sees }) => {
    const { bed } = stage;
    const view = await bed.views.view(target.id, "launch");
    await bed.service.approve({
      taskId: target.id,
      script: "launch",
      fingerprint:
        sees === "this"
          ? (view.state.question?.fingerprint ?? ANOTHER_FINGERPRINT)
          : ANOTHER_FINGERPRINT,
    });
  },
  decline: ({ stage, target }) =>
    stage.bed.service.decline({ taskId: target.id, script: "launch" }),
  revoke: ({ stage }) => revokeEverything(stage.bed),
  exit: async ({ stage, target }, { code }) => {
    const watch = stage.bed.module.get(ScriptWatchService);
    const ended = watch.ended(scriptRunIdOf(target.id, "launch"));
    if (target.pid !== null) {
      stage.bed.processes.exit(target.pid, {
        code,
        signal: null,
        error: null,
      });
    }
    await ended;
  },
  stop: ({ stage, target }) => stage.bed.service.stop(target.id),
  turn: async ({ stage, target }) => {
    target.on = !target.on;
    await stage.bed.turnTask({
      index: target.index,
      state: target.on ? "on" : "off",
    });
  },
};

const FIRST_PID = 5000;

function launchPidsOf({ bed }: Stage, { launch }: LiveTask): number[] {
  return bed.processes.spawned.flatMap(({ cwd, args }, place) =>
    `${cwd}/${args.at(-1) ?? ""}` === launch ? [FIRST_PID + place] : [],
  );
}

function sinceOrigin({ origin }: Stage, date: string | null): number | null {
  return date === null ? null : Date.parse(date) - origin;
}

function portsOf({ tasks }: Stage, live: LiveTask): string {
  const { ports } = live;
  if (ports === null) return "none";
  return tasks.some((other) => other !== live && other.ports === ports)
    ? "shared"
    : "its own";
}

async function observeStage(stage: Stage, observe: Observe): Promise<void> {
  let started = 0;
  for (const live of stage.tasks) {
    const pids = launchPidsOf(stage, live);
    live.pid = pids.at(-1) ?? null;
    started += pids.length;
    const { state, port } = await stage.bed.views.view(live.id, "launch");
    const { status, question, end } = state;
    const kept = live.ports === null || live.ports === port;
    live.ports = port;
    observe("run", { status, asks: question !== null });
    observe("end", {
      failure: end?.failure ?? null,
      exitCode: end?.exitCode ?? null,
    });
    observe(
      "dates",
      end === null
        ? null
        : {
            startedAt: sinceOrigin(stage, end.startedAt),
            endedAt: sinceOrigin(stage, end.endedAt),
          },
    );
    observe("ports", kept ? portsOf(stage, live) : "changed");
  }
  observe("started", started);
}

function driverWith(changes: Partial<Perform> = {}): Driver<History> {
  const perform: Perform = { ...PERFORM, ...changes };
  return async (history, observe) => {
    const { bed, reset } = await sharedBed();
    const stage = await openStage(bed);
    try {
      for (const action of history) {
        stage.bed.clock.advance(TICK_MS);
        const target = stage.tasks[action.task];
        if (target === undefined) continue;
        await dispatch(perform, { subject: { stage, target }, action });
        await quiet(stage);
        await observeStage(stage, observe);
      }
    } finally {
      await closeStage(stage);
      await reset();
    }
  };
}

const TRUSTED_AND_RUNNING: History = [
  { kind: "write", task: 0, version: 0 },
  { kind: "run", task: 0 },
  { kind: "approve", task: 0, sees: "this" },
];

const ORACLE: Oracle<History> = {
  name: "script run of a task",
  owns: [
    "packages/core/src/modules/script/script.service.ts",
    "packages/core/src/modules/script/services/script-runner/script-runner.service.ts",
    "packages/core/src/modules/script/domain/script-run/script-run.aggregate.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    run: "runs-only-what-is-trusted",
    started: "one-start-per-ask",
    end: "a-stop-fails-the-run",
    dates: "a-run-keeps-its-own-dates",
    ports: "a-task-keeps-its-ports",
  },
  histories,
  constructed: {
    "a run that passed, then a file that cannot be read": [
      ...TRUSTED_AND_RUNNING,
      { kind: "exit", task: 0, code: 0 },
      { kind: "breakFile", task: 0 },
      { kind: "run", task: 0 },
    ],
    "trust revoked while launch runs, then a stop and another run": [
      ...TRUSTED_AND_RUNNING,
      { kind: "revoke", task: 0 },
      { kind: "run", task: 0 },
      { kind: "stop", task: 0 },
      { kind: "run", task: 0 },
      { kind: "decline", task: 0 },
    ],
    "two tasks that wait for the same trust": [
      { kind: "write", task: 1, version: 0 },
      { kind: "run", task: 1 },
      ...TRUSTED_AND_RUNNING,
      { kind: "turn", task: 0 },
      { kind: "turn", task: 0 },
    ],
    "a run that fails by itself": [
      ...TRUSTED_AND_RUNNING,
      { kind: "exit", task: 0, code: 3 },
    ],
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(),
  reach: {
    states: [
      "nothing ran",
      "waiting",
      "running",
      "passed",
      "exit",
      "stopped",
      "declined",
      "unreadable",
      "revoked",
      "off",
      "the other task waits for the same trust",
    ],
    classify: (history) => {
      const { states } = simulate(history);
      return states.length === 0 ? ["nothing ran"] : states;
    },
  },
  calibrations: [
    {
      name: "that revokes nothing",
      laws: ["runs-only-what-is-trusted"],
      driver: driverWith({ revoke: () => Promise.resolve() }),
    },
    {
      name: "that runs again a launch under way",
      laws: ["one-start-per-ask"],
      driver: driverWith({
        run: async (scene, action) => {
          const { bed } = scene.stage;
          if ((await bed.service.runningOf(scene.target.id)) === "running") {
            await bed.service.stop(scene.target.id);
          }
          return PERFORM.run(scene, action);
        },
      }),
    },
    {
      name: "that takes a stop for an exit",
      laws: ["a-stop-fails-the-run"],
      driver: driverWith({
        stop: (scene, { task: place }) =>
          PERFORM.exit(scene, { kind: "exit", task: place, code: 3 }),
      }),
    },
    {
      name: "that dates an end late",
      laws: ["a-run-keeps-its-own-dates"],
      driver: driverWith({
        exit: (scene, action) => {
          scene.stage.bed.clock.advance(1);
          return PERFORM.exit(scene, action);
        },
      }),
    },
    {
      name: "that gives ports back at a stop",
      laws: ["a-task-keeps-its-ports"],
      driver: driverWith({
        stop: async (scene, action) => {
          await PERFORM.stop(scene, action);
          await scene.stage.bed.module
            .get(PortService)
            .release(scene.target.id);
        },
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: 20 });

exhaustiveSuite<History, History, Action>(ORACLE, {
  starts: {
    "a script that passed": [
      ...TRUSTED_AND_RUNNING,
      { kind: "exit", task: 0, code: 0 },
    ],
    "no script": [],
    "a script that waits": TRUSTED_AND_RUNNING.slice(0, 2),
    "a script that runs": TRUSTED_AND_RUNNING,
    "two tasks that wait for the same trust": [
      { kind: "write", task: 1, version: 0 },
      { kind: "run", task: 1 },
      ...TRUSTED_AND_RUNNING.slice(0, 2),
    ],
  },
  actions: {
    "write another script": { kind: "write", task: 0, version: 1 },
    "write the first script again": { kind: "write", task: 0, version: 0 },
    "break the file": { kind: "breakFile", task: 0 },
    run: { kind: "run", task: 0 },
    "run the other task": { kind: "run", task: 1 },
    approve: { kind: "approve", task: 0, sees: "this" },
    "approve another script": { kind: "approve", task: 0, sees: "another" },
    decline: { kind: "decline", task: 0 },
    revoke: { kind: "revoke", task: 0 },
    pass: { kind: "exit", task: 0, code: 0 },
    fail: { kind: "exit", task: 0, code: 3 },
    stop: { kind: "stop", task: 0 },
    "turn on or off": { kind: "turn", task: 0 },
  },
  history: ({ start, actions }) => [...start, ...actions],
  admissible: null,
  state: null,
});
