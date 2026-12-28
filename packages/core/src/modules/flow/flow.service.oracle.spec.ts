import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  RunStatus,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FlowService,
  type FlowRunView,
} from "@repo/core/modules/flow/flow.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  taskBedResetOf,
  resetWhenExhaustive,
} from "@repo/core/test-utils/bed-reset";
import {
  bootFlows,
  createFlowTask,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import { sessionCreationOf } from "@repo/core/test-utils/session-creation-testing";
import { firstSessionOf } from "@repo/core/test-utils/task-creation-testing";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

type NamedStep = "own" | "earlier" | "later";
type Failing = "is saved" | "is not saved";

type Action =
  | { kind: "next"; run: number; step: NamedStep }
  | { kind: "marker"; run: number; step: NamedStep }
  | { kind: "nextAndMarker"; run: number }
  | { kind: "nextTwice"; run: number }
  | { kind: "nextTwiceFirstFails"; run: number }
  | { kind: "nextFails"; run: number; failing: Failing }
  | { kind: "markerFails"; run: number; failing: Failing }
  | { kind: "retry" }
  | { kind: "end"; run: number }
  | { kind: "editFlow" }
  | { kind: "deleteFlow" }
  | { kind: "restart" };

interface History {
  transitions: Transition[];
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "records-the-run-with-its-session",
    statement:
      "launching a flow records one run, running its first step, and creates that step's session, titled by its prompt",
    authority:
      'ADR-0160: "The flow run is recorded before its session is created"; ADR-0202: "`flow_run` holds one row per launch of a flow", "A run is `running` once launched or handed over"; ADR-0175: "The new session is titled from its prompt as any session"',
  },
  {
    id: "one-hand-over-starts-one-session",
    statement:
      "a step hands over once, from its own session, to one new session of the same task, whatever comes twice, late or at the same time, ends in success and turns its own session off",
    authority:
      'ADR-0175: "a Next step asked twice, or a step-done marker read after a click, starts one session only", "It then turns the previous session off"; ADR-0202: "A hand-over ends the step run in `success` and starts the next one `running` in the same save"',
  },
  {
    id: "a-marker-moves-only-a-step-that-goes-on",
    statement:
      "a step-done marker starts the next step only when it comes from the current step and this step goes on by itself; it ends the run in success on the last step, and leaves any other current step waiting",
    authority:
      'ADR-0161: "does nothing when there is none or when the current step waits for you", "a marker counts only for the step whose reply carried it"; ADR-0202: "It is `waiting` when a reply ends without ending its step, and `success` when its last step ends"',
  },
  {
    id: "a-session-not-created-fails-its-step",
    statement:
      "when the next session cannot be created its step is kept, failed, and the run waits on it; Retry starts that step, and not the one before it",
    authority:
      'ADR-0240: "A next step whose session cannot be created is therefore kept, failed, instead of being taken back as ADR-0202 had it: Retry starts that step, and not the one before it"',
  },
  {
    id: "the-end-of-a-session-fails-its-step",
    statement:
      "the end of the session of a running step fails that step and the run waits on it; a step that waits for the user keeps waiting, and a step already over stays as it is",
    authority:
      'ADR-0240: "A step still running fails, and the run waits on a failed stop", "A step that waits for the user keeps waiting, since its conversation can be resumed", "A run that is over changes only on a restart"',
  },
  {
    id: "a-restart-takes-back-a-lost-hand-over",
    statement:
      "a restart takes back the hand-over the app left before its session was created, never a step that failed, interrupts a run left running whose claude is gone, keeps every other one, and turns every session off",
    authority:
      'ADR-0240: "Start-up still takes back a step the app left before its session was created, never one that failed"; ADR-0202: "a run still `running` whose current step\'s session has no live claude becomes `interrupted`, with that step run"',
  },
  {
    id: "plays-the-flow-as-it-was-launched",
    statement:
      "a run keeps the steps, the args and the text it was launched with, whatever becomes of the flow file or of its sessions",
    authority:
      'flow GLOSSARY "Flow snapshot": "The flow as it was when its run began"; ADR-0178: "a step started later resolves its prompt from what the run froze"',
  },
  {
    id: "each-step-starts-with-its-own-settings",
    statement:
      "a step's session starts a fresh conversation with that step's model and prompt",
    authority:
      'ADR-0175: "Its first start is a first start, `claude --session-id <new id> …`, never `--resume`"; "with the step\'s model, effort and prompt"; ADR-0252: "a step\'s prompt starts with `/verdikt-flow:<skill>`", "The folder is removed once the run is over"',
  },
];

const LIMITS =
  "Every history runs in one booted app on the fakes of git, disk and Claude Code; a restart replays the start-up of the session and flow services on it. The marker reaches the service as StepAdvanceService hands it over: how a reply is read is another spec's. A flow here is linear skill steps: scripts, questions, routes, items and what the user does to a run are the flow run oracle's and the hand specs'. No claude process runs, so a restart finds every running step without one. A task whose creation fails after its session is the task module's.";

const MAX_STEPS = 4;
const MAX_ACTIONS = 8;
const RUNS = 25;
const TICK_MS = 1000;
const SETTLED_TURNS = 4;
const ARGUMENT = "the login";
const NOT_CREATED = "the session could not be created";
const NOT_SAVED = "the failure could not be saved";
const FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;

const runPick = fc.nat(MAX_STEPS);
const namedStep = fc.oneof(
  { weight: 4, arbitrary: fc.constant<NamedStep>("own") },
  { weight: 1, arbitrary: fc.constantFrom<NamedStep>("earlier", "later") },
);
const failing = fc.constantFrom<Failing>("is saved", "is not saved");

const histories: fc.Arbitrary<History> = fc.record({
  transitions: fc.array(fc.constantFrom<Transition>("waits", "goes-on"), {
    minLength: 1,
    maxLength: MAX_STEPS,
  }),
  actions: fc.array(
    fc.oneof(
      fc.record({
        kind: fc.constantFrom("next" as const, "marker" as const),
        run: runPick,
        step: namedStep,
      }),
      fc.record({
        kind: fc.constantFrom(
          "nextAndMarker" as const,
          "nextTwice" as const,
          "nextTwiceFirstFails" as const,
          "end" as const,
        ),
        run: runPick,
      }),
      fc.record({
        kind: fc.constantFrom("nextFails" as const, "markerFails" as const),
        run: runPick,
        failing,
      }),
      fc.record({
        kind: fc.constantFrom(
          "retry" as const,
          "editFlow" as const,
          "deleteFlow" as const,
          "restart" as const,
        ),
      }),
    ),
    { maxLength: MAX_ACTIONS },
  ),
});

function skillOf(step: number): string {
  return `skill-${String(step)}`;
}

function argsOf(step: number): string | null {
  return step % 2 === 0 ? null : `part ${String(step)} of $ARGUMENTS`;
}

function promptOf(step: number): string {
  const text =
    step % 2 === 0 ? ARGUMENT : `part ${String(step)} of ${ARGUMENT}`;
  return `/${skillOf(step)} ${text}`;
}

function modelOf(step: number): string {
  return step % 2 === 0 ? "opus" : "haiku";
}

function flowText(transitions: readonly Transition[]): string {
  const steps = transitions.map((transition, step) =>
    [
      `  - skill: ${skillOf(step)}`,
      `    then: ${transition}`,
      ...(step % 2 === 0
        ? []
        : [`    args: "${argsOf(step) ?? ""}"`, `    model: ${modelOf(step)}`]),
    ].join("\n"),
  );
  return `steps:\n${steps.join("\n")}\n`;
}

function stepNamed(step: NamedStep, own: number): number {
  if (step === "own") return own;
  return step === "earlier" ? own - 1 : own + 1;
}

interface ModelStep {
  name: string | null;
  stepIndex: number;
  status: RunStatus;
  started: number;
  ended: number | null;
  on: boolean;
  lost: boolean;
  recorded: boolean;
}

interface World {
  transitions: readonly Transition[];
  status: RunStatus;
  steps: ModelStep[];
  observations: Observation[];
  states: string[];
  tick: number;
}

interface Attempt {
  run: ModelStep;
  step: number;
  marker: boolean;
}

function recorded(world: World): ModelStep[] {
  return world.steps.filter((step) => step.recorded);
}

function isCurrent(world: World, run: ModelStep): boolean {
  return (
    recorded(world).at(-1) === run &&
    run.status !== "failed" &&
    world.status !== "success"
  );
}

function isLast(world: World, run: ModelStep): boolean {
  return run.stepIndex === world.transitions.length - 1;
}

function startedAs(world: World, prompt: string): string {
  return world.status === "success"
    ? prompt
    : prompt.replace("/", "/verdikt-flow:");
}

function allows(world: World, { run, step, marker }: Attempt): boolean {
  return (
    step === run.stepIndex &&
    isCurrent(world, run) &&
    !isLast(world, run) &&
    (!marker || world.transitions[run.stepIndex] === "goes-on")
  );
}

function handOver(world: World, run: ModelStep): ModelStep {
  const next: ModelStep = {
    name: `run-${String(world.steps.filter(({ name }) => name !== null).length)}`,
    stepIndex: run.stepIndex + 1,
    status: "running",
    started: world.tick,
    ended: null,
    on: true,
    lost: false,
    recorded: true,
  };
  run.status = "success";
  run.ended = world.tick;
  world.status = "running";
  world.steps.push(next);
  return next;
}

function moves(world: World, run: ModelStep): void {
  handOver(world, run);
  run.on = false;
}

function becomes(
  world: World,
  { run, status }: { run: ModelStep; status: RunStatus },
): void {
  run.status = status;
  run.ended = status === "success" ? world.tick : null;
  world.status = status;
}

function settles(
  world: World,
  { run, step }: { run: ModelStep; step: number },
): void {
  if (step !== run.stepIndex || !isCurrent(world, run)) return;
  if (isLast(world, run)) world.states.push("ended in success");
  becomes(world, { run, status: isLast(world, run) ? "success" : "waiting" });
}

function pickable(steps: readonly ModelStep[]): ModelStep[] {
  return steps.filter(({ lost }) => !lost);
}

function answerOf(world: World, run: ModelStep): object {
  const next = recorded(world).find(
    ({ stepIndex }) => stepIndex === run.stepIndex + 1,
  );
  return { stepIndex: run.stepIndex, next: next?.name ?? null };
}

function modelNext(world: World, { run, step }: Omit<Attempt, "marker">): void {
  const allowed = allows(world, { run, step, marker: false });
  world.states.push(allowed ? "handed over by hand" : "Next step refused");
  if (allowed) moves(world, run);
  world.observations.push({ checkpoint: "next", value: answerOf(world, run) });
}

function fails(world: World, step: ModelStep): void {
  step.status = "failed";
  step.ended = world.tick;
  world.status = "waiting";
}

interface Failure extends Omit<Attempt, "step"> {
  failing: Failing;
}

function modelFailure(
  world: World,
  { run, marker, failing: way }: Failure,
): void {
  const allowed = allows(world, { run, step: run.stepIndex, marker });
  if (allowed) {
    world.states.push(`not created, which ${way}`);
    const next = handOver(world, run);
    next.lost = true;
    next.on = false;
    if (way === "is saved") {
      next.name = null;
      fails(world, next);
    }
  } else if (marker) {
    settles(world, { run, step: run.stepIndex });
  }
  const quiet = marker ? false : answerOf(world, run);
  world.observations.push({
    checkpoint: "failure",
    value: !allowed
      ? quiet
      : way === "is not saved"
        ? NOT_SAVED
        : marker || answerOf(world, run),
  });
}

function modelTwoAtOnce(world: World, run: ModelStep): boolean {
  const allowed = allows(world, { run, step: run.stepIndex, marker: false });
  if (allowed) {
    moves(world, run);
    world.states.push("two hand-overs at once");
  }
  return allowed;
}

const PREDICTED: Handlers<Action, { world: World; run: ModelStep }, void> = {
  next: ({ world, run }, { step }) => {
    modelNext(world, { run, step: stepNamed(step, run.stepIndex) });
  },
  marker: ({ world, run }, { step }) => {
    const from = stepNamed(step, run.stepIndex);
    const allowed = allows(world, { run, step: from, marker: true });
    world.states.push(allowed ? "went on by itself" : "marker refused");
    if (allowed) moves(world, run);
    else settles(world, { run, step: from });
    world.observations.push({ checkpoint: "marker", value: allowed });
  },
  nextAndMarker: ({ world, run }) => {
    if (!modelTwoAtOnce(world, run))
      settles(world, { run, step: run.stepIndex });
    world.observations.push({
      checkpoint: "next",
      value: answerOf(world, run),
    });
  },
  nextTwice: ({ world, run }) => {
    modelTwoAtOnce(world, run);
    world.observations.push(
      { checkpoint: "next", value: answerOf(world, run) },
      { checkpoint: "next", value: answerOf(world, run) },
    );
  },
  nextTwiceFirstFails: ({ world, run }) => {
    const allowed = allows(world, {
      run,
      step: run.stepIndex,
      marker: false,
    });
    if (allowed) {
      const next = handOver(world, run);
      next.lost = true;
      next.on = false;
      next.name = null;
      fails(world, next);
      world.states.push("the second of two finds the step failed");
    }
    world.observations.push(
      { checkpoint: "failure", value: answerOf(world, run) },
      { checkpoint: "next", value: answerOf(world, run) },
    );
  },
  nextFails: ({ world, run }, action) => {
    modelFailure(world, { run, marker: false, failing: action.failing });
  },
  markerFails: ({ world, run }, action) => {
    modelFailure(world, { run, marker: true, failing: action.failing });
  },
  retry: ({ world }) => {
    const [before, current] = recorded(world).slice(-2);
    if (before === undefined || current?.name !== null) return;
    current.name = `run-${String(world.steps.filter(({ name }) => name !== null).length)}`;
    current.status = "running";
    current.ended = null;
    current.lost = false;
    current.on = true;
    before.on = false;
    world.status = "running";
    world.states.push("a failed step started again");
  },
  end: ({ world, run }) => {
    if (run.on) world.states.push("session ended");
    run.on = false;
    if (isCurrent(world, run) && run.status === "running") {
      fails(world, run);
      world.states.push("a step failed by the end of its session");
    }
  },
  editFlow: ({ world }) => {
    world.states.push("flow file edited");
  },
  deleteFlow: ({ world }) => {
    world.states.push("flow file deleted");
  },
  restart: ({ world }) => {
    for (const step of world.steps) step.on = false;
    const current = recorded(world).at(-1);
    if (current === undefined || world.status !== "running") return;
    if (!current.lost) {
      world.states.push("restart with a step running");
      becomes(world, { run: current, status: "interrupted" });
      return;
    }
    world.states.push("restart after a lost hand-over");
    current.recorded = false;
    const before = recorded(world).at(-1);
    if (before !== undefined)
      becomes(world, { run: before, status: "waiting" });
  },
};

const SETTLED_BY: Record<Action["kind"], string> = {
  next: "moved",
  marker: "moved-by-marker",
  nextAndMarker: "moved",
  nextTwice: "moved",
  nextTwiceFirstFails: "moved-after-failure",
  nextFails: "moved-after-failure",
  markerFails: "moved-after-failure",
  retry: "moved-after-failure",
  end: "ended",
  editFlow: "flow-kept",
  deleteFlow: "flow-kept",
  restart: "restarted",
};

function runOf(world: World): object {
  return {
    status: world.status,
    steps: recorded(world).map(
      ({ name, stepIndex, status, started, ended }) => ({
        name,
        stepIndex,
        status,
        started,
        ended,
      }),
    ),
  };
}

function sessionsOf(world: World): object[] {
  return pickable(world.steps).map(({ name, stepIndex, on }) => ({
    name,
    title: promptOf(stepIndex),
    state: on ? "on" : "off",
  }));
}

function simulate(history: History): World {
  const root: ModelStep = {
    name: "run-0",
    stepIndex: 0,
    status: "running",
    started: 0,
    ended: null,
    on: true,
    lost: false,
    recorded: true,
  };
  const world: World = {
    transitions: history.transitions,
    status: "running",
    steps: [root],
    observations: [],
    states: [],
    tick: 0,
  };
  const observeWorld = (checkpoint: string): void => {
    world.observations.push({
      checkpoint,
      value: { run: runOf(world), sessions: sessionsOf(world) },
    });
    world.observations.push({
      checkpoint: "views",
      value: pickable(world.steps).map((run) => ({
        ...answerOf(world, run),
        done: isLast(world, run),
        steps: history.transitions.map((transition, step) => ({
          kind: "skill",
          id: skillOf(step),
          skill: skillOf(step),
          version: { skill: skillOf(step), level: "project" },
          args: argsOf(step),
          prompt: promptOf(step),
          transition,
          status: recorded(world)[step]?.status ?? null,
          round: 0,
        })),
      })),
    });
  };
  observeWorld("launched");
  for (const action of history.actions) {
    world.tick += 1;
    const runs = pickable(world.steps);
    const run =
      "run" in action ? (runs[action.run % runs.length] ?? root) : root;
    dispatch(PREDICTED, { subject: { world, run }, action });
    observeWorld(SETTLED_BY[action.kind]);
  }
  if (
    world.steps.some(
      ({ lost, stepIndex }) =>
        !lost && stepIndex > 0 && stepIndex === history.transitions.length - 1,
    )
  ) {
    world.states.push("reached the last step");
  }
  world.observations.push({
    checkpoint: "starts",
    value: pickable(world.steps)
      .filter(({ on }) => on)
      .map(({ name, stepIndex }) => ({
        name,
        fresh: true,
        model: modelOf(stepIndex),
        prompt: startedAs(world, promptOf(stepIndex)),
      })),
  });
  return world;
}

interface Faults {
  creations: number;
  failures: number;
}

interface Bed {
  flows: FlowBed;
  service: FlowService;
  sessions: SessionService;
  runs: FlowRunRepositoryPort;
  faults: Faults;
  histories: number;
  reset: () => Promise<void>;
}

function faulted(faults: Faults, fault: keyof Faults): boolean {
  if (faults[fault] === 0) return false;
  faults[fault] -= 1;
  return true;
}

async function bootBed(): Promise<Bed> {
  const flows = await bootFlows();
  flows.skillDisk.put(
    `${FLOW_BED_ROOT}/.claude/skills`,
    Array.from({ length: MAX_STEPS }, (_, step) => ({
      folder: skillOf(step),
      text: "",
    })),
  );
  const faults: Faults = { creations: 0, failures: 0 };
  const runs = flows.module.get<symbol, FlowRunRepositoryPort>(
    FLOW_RUN_REPOSITORY,
  );
  const sessions = flows.module.get(SessionService);
  const creation = sessionCreationOf(flows.module);
  const create = creation.create.bind(creation);
  const saveRun = runs.save.bind(runs);
  const saves = vi.spyOn(runs, "save").mockImplementation(saveRun);
  vi.spyOn(creation, "create").mockImplementation(async (session, step) => {
    if (faulted(faults, "creations")) {
      if (faulted(faults, "failures")) {
        saves.mockImplementationOnce(() =>
          Promise.reject(new Error(NOT_SAVED)),
        );
      }
      throw new Error(NOT_CREATED);
    }
    return create(session, step);
  });
  return {
    flows,
    service: flows.module.get(FlowService),
    sessions,
    runs,
    faults,
    histories: 0,
    reset: await resetWhenExhaustive(() => taskBedResetOf(flows)),
  };
}

const shared: { bed: Promise<Bed> | null } = { bed: null };

function sharedBed(): Promise<Bed> {
  shared.bed ??= bootBed();
  return shared.bed;
}

afterAll(async () => {
  const bed = await shared.bed;
  await bed?.flows.module.close();
});

interface Stage {
  bed: Bed;
  taskId: string;
  flowName: string;
  startedAt: number;
  names: Map<string, string>;
}

interface Target {
  stage: Stage;
  sessionId: string;
  stepIndex: number;
}

type Observed = Observation[];

function nameOf(stage: Stage, sessionId: string | null): string | null {
  return sessionId === null
    ? null
    : (stage.names.get(sessionId) ?? "a run nobody handed over to");
}

async function storedRun(stage: Stage): Promise<FlowRunAggregate> {
  const run = (await stage.bed.runs.findAll()).find(
    ({ ref }) => ref.name === stage.flowName,
  );
  if (run === undefined) throw new Error("the launch recorded no run");
  return run;
}

async function settled(stage: Stage): Promise<void> {
  let before = "";
  for (let quiet = 0; quiet < SETTLED_TURNS;) {
    await new Promise((resolve) => setImmediate(resolve));
    const { status } = await storedRun(stage);
    quiet = status === before ? quiet + 1 : 0;
    before = status;
  }
}

async function learnNames(stage: Stage): Promise<void> {
  for (const { sessionId } of (await storedRun(stage)).steps) {
    if (sessionId !== null && !stage.names.has(sessionId)) {
      stage.names.set(sessionId, `run-${String(stage.names.size)}`);
    }
  }
}

function nextIn(stage: Stage, next: FlowRunView["next"]): string | null {
  return next?.kind === "session" ? nameOf(stage, next.sessionId) : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function askNext(
  { stage, sessionId }: Target,
  fromStep: number,
): Promise<object | string> {
  try {
    const view = await stage.bed.flows.commands.execute(
      new NextStepCommand({ sessionId, fromStep }),
    );
    await learnNames(stage);
    return {
      stepIndex: view.stepIndex,
      next: nextIn(stage, view.next),
    };
  } catch (error) {
    return messageOf(error);
  }
}

async function tellMarker(
  { stage, sessionId }: Target,
  stepIndex: number,
): Promise<boolean | string> {
  try {
    return await stage.bed.service.replyEnded({
      sessionId,
      lastAssistantMessage: "Done.\n\n<verdikt-step-done/>",
      stepIndex,
    });
  } catch (error) {
    return messageOf(error);
  }
}

async function failed<Answer>(
  { stage }: Target,
  { way, ask }: { way: Failing; ask: () => Promise<Answer> },
): Promise<Observed> {
  const { faults } = stage.bed;
  faults.creations = 1;
  faults.failures = way === "is not saved" ? 1 : 0;
  try {
    return [{ checkpoint: "failure", value: await ask() }];
  } finally {
    faults.creations = 0;
    faults.failures = 0;
  }
}

type Perform = Handlers<Action, Target, Promise<Observed>>;

const PERFORM: Perform = {
  next: async (target, { step }) => [
    {
      checkpoint: "next",
      value: await askNext(target, stepNamed(step, target.stepIndex)),
    },
  ],
  marker: async (target, { step }) => [
    {
      checkpoint: "marker",
      value: await tellMarker(target, stepNamed(step, target.stepIndex)),
    },
  ],
  nextAndMarker: async (target) => {
    const [value] = await Promise.all([
      askNext(target, target.stepIndex),
      tellMarker(target, target.stepIndex),
    ]);
    return [{ checkpoint: "next", value }];
  },
  nextTwice: async (target) => {
    const answers = await Promise.all([
      askNext(target, target.stepIndex),
      askNext(target, target.stepIndex),
    ]);
    return answers.map((value) => ({ checkpoint: "next", value }));
  },
  nextTwiceFirstFails: async (target) => {
    const { faults } = target.stage.bed;
    faults.creations = 1;
    const [first, second] = await Promise.all([
      askNext(target, target.stepIndex),
      askNext(target, target.stepIndex),
    ]);
    faults.creations = 0;
    return [
      { checkpoint: "failure", value: first },
      { checkpoint: "next", value: second },
    ];
  },
  nextFails: (target, action) =>
    failed(target, {
      way: action.failing,
      ask: () => askNext(target, target.stepIndex),
    }),
  markerFails: (target, action) =>
    failed(target, {
      way: action.failing,
      ask: () => tellMarker(target, target.stepIndex),
    }),
  retry: async ({ stage }) => {
    const run = await storedRun(stage);
    const current = run.currentStep();
    if (current?.status === "failed" && current.sessionId === null) {
      await stage.bed.service.rerunStep({ runId: run.id, seq: current.seq });
    }
    return [];
  },
  end: async ({ stage, sessionId }) => {
    await stage.bed.sessions.ended(sessionId, null);
    await settled(stage);
    return [];
  },
  editFlow: ({ stage }) => {
    stage.bed.flows.flowDisk.put(FLOWS, [
      { name: stage.flowName, text: `steps:\n  - skill: ${skillOf(0)}\n` },
    ]);
    return Promise.resolve([]);
  },
  deleteFlow: ({ stage }) => {
    stage.bed.flows.flowDisk.put(FLOWS, []);
    return Promise.resolve([]);
  },
  restart: async ({ stage }) => {
    await stage.bed.sessions.onApplicationBootstrap();
    await stage.bed.service.onApplicationBootstrap();
    return [];
  },
};

async function launchStage(
  bed: Bed,
  transitions: readonly Transition[],
): Promise<Stage> {
  bed.histories += 1;
  const taskId = `0190a3c2-7b1e-7c00-8000-${String(bed.histories).padStart(12, "0")}`;
  const flowName = `ship-${String(bed.histories)}`;
  bed.flows.flowDisk.put(FLOWS, [
    { name: flowName, text: flowText(transitions) },
  ]);
  const session = firstSessionOf(taskId, { model: "opus", effort: "high" });
  const startedAt = bed.flows.clock.now().getTime();
  await createFlowTask(bed.flows, {
    orgId: null,
    id: taskId,
    prompt: `/${flowName} ${ARGUMENT}`,
    inputs: null,
    from: "base",
    startRef: null,
    session,
  });
  return {
    bed,
    taskId,
    flowName,
    startedAt,
    names: new Map([[session.id, "run-0"]]),
  };
}

async function sessionsIn(stage: Stage) {
  const { bed, taskId } = stage;
  const listed = (await bed.sessions.forTasks([taskId])).get(taskId) ?? [];
  return listed
    .map(({ id, title, state }) => ({
      id,
      name: nameOf(stage, id) ?? "",
      title,
      state,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
}

async function worldOf(stage: Stage): Promise<object> {
  const tickOf = (at: Date): number =>
    (at.getTime() - stage.startedAt) / TICK_MS;
  const run = await storedRun(stage);
  return {
    run: {
      status: run.status,
      steps: run.steps.map(
        ({ seq, sessionId, status, startedAt, endedAt }) => ({
          name: nameOf(stage, sessionId),
          stepIndex: run.path().placeOf(seq),
          status,
          started: tickOf(startedAt),
          ended: endedAt === null ? null : tickOf(endedAt),
        }),
      ),
    },
    sessions: (await sessionsIn(stage)).map(({ name, title, state }) => ({
      name,
      title,
      state,
    })),
  };
}

async function viewsOf(stage: Stage): Promise<object[]> {
  const views = [];
  for (const { id } of await sessionsIn(stage)) {
    const view = await stage.bed.service.run(id);
    views.push({
      stepIndex: view?.stepIndex,
      next: nextIn(stage, view?.next ?? null),
      done: view?.done,
      steps: view?.steps.map((step) =>
        step.kind === "skill" && step.version !== null
          ? {
              ...step,
              version: { skill: step.version.skill, level: step.version.level },
            }
          : step,
      ),
    });
  }
  return views;
}

async function startsOf(stage: Stage): Promise<object[]> {
  const starts = [];
  for (const { id, name, state } of await sessionsIn(stage)) {
    if (state === "off") continue;
    const { args } = await stage.bed.sessions.startOf(id);
    starts.push({
      name,
      fresh: args[0] === "--session-id" && !args.includes("--resume"),
      model: args[args.indexOf("--model") + 1],
      prompt: args.at(-1),
    });
  }
  return starts;
}

function driverWith(changes: Partial<Perform> = {}): Driver<History> {
  const perform: Perform = { ...PERFORM, ...changes };
  return async (history, observe) => {
    const bed = await sharedBed();
    const stage = await launchStage(bed, history.transitions);
    const observeWorld = async (checkpoint: string): Promise<void> => {
      observe(checkpoint, await worldOf(stage));
      observe("views", await viewsOf(stage));
    };
    await observeWorld("launched");
    for (const action of history.actions) {
      bed.flows.clock.advance(TICK_MS);
      const sessions = await sessionsIn(stage);
      const picked =
        "run" in action ? sessions[action.run % sessions.length] : sessions[0];
      if (picked === undefined) throw new Error("the task has no session");
      const run = await storedRun(stage);
      const target: Target = {
        stage,
        sessionId: picked.id,
        stepIndex: run.runs().stepOf(picked.id)?.seq ?? 0,
      };
      const seen: Observed = await dispatch(perform, {
        subject: target,
        action,
      });
      await learnNames(stage);
      for (const { checkpoint, value } of seen) observe(checkpoint, value);
      await observeWorld(SETTLED_BY[action.kind]);
    }
    observe("starts", await startsOf(stage));
    bed.flows.clock.advance(TICK_MS);
    await bed.reset();
  };
}

const ORACLE: Oracle<History> = {
  name: "flow lifecycle",
  owns: ["packages/core/src/modules/flow/flow.service.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    launched: "records-the-run-with-its-session",
    next: "one-hand-over-starts-one-session",
    moved: "one-hand-over-starts-one-session",
    marker: "a-marker-moves-only-a-step-that-goes-on",
    "moved-by-marker": "a-marker-moves-only-a-step-that-goes-on",
    failure: "a-session-not-created-fails-its-step",
    "moved-after-failure": "a-session-not-created-fails-its-step",
    restarted: "a-restart-takes-back-a-lost-hand-over",
    views: "plays-the-flow-as-it-was-launched",
    ended: "the-end-of-a-session-fails-its-step",
    "flow-kept": "plays-the-flow-as-it-was-launched",
    starts: "each-step-starts-with-its-own-settings",
  },
  histories,
  constructed: {
    "a flow played to its last step, its file edited then deleted": {
      transitions: ["goes-on", "waits", "goes-on"],
      actions: [
        { kind: "editFlow" },
        { kind: "marker", run: 0, step: "own" },
        { kind: "deleteFlow" },
        { kind: "marker", run: 1, step: "own" },
        { kind: "next", run: 1, step: "own" },
        { kind: "next", run: 2, step: "own" },
        { kind: "marker", run: 2, step: "own" },
      ],
    },
    "a session not created, which is not saved, a restart, then Next step": {
      transitions: ["waits", "waits"],
      actions: [
        { kind: "nextFails", run: 0, failing: "is not saved" },
        { kind: "next", run: 0, step: "own" },
        { kind: "restart" },
        { kind: "next", run: 0, step: "own" },
      ],
    },
    "a session not created on a marker, which is not saved, a restart, then the marker":
      {
        transitions: ["goes-on", "waits"],
        actions: [
          { kind: "markerFails", run: 0, failing: "is not saved" },
          { kind: "restart" },
          { kind: "marker", run: 0, step: "own" },
          { kind: "restart" },
        ],
      },
    "a session not created twice, each step started by Retry": {
      transitions: ["goes-on", "waits", "waits"],
      actions: [
        { kind: "nextFails", run: 0, failing: "is saved" },
        { kind: "next", run: 0, step: "own" },
        { kind: "restart" },
        { kind: "retry" },
        { kind: "nextTwiceFirstFails", run: 1 },
        { kind: "retry" },
        { kind: "end", run: 1 },
      ],
    },
    "a click and the marker at once": {
      transitions: ["goes-on", "goes-on", "waits"],
      actions: [
        { kind: "nextAndMarker", run: 0 },
        { kind: "marker", run: 0, step: "own" },
        { kind: "marker", run: 1, step: "earlier" },
        { kind: "nextAndMarker", run: 1 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(),
  reach: {
    states: [
      "handed over by hand",
      "Next step refused",
      "went on by itself",
      "marker refused",
      "two hand-overs at once",
      "the second of two finds the step failed",
      "not created, which is saved",
      "not created, which is not saved",
      "a failed step started again",
      "restart with a step running",
      "ended in success",
      "restart after a lost hand-over",
      "session ended",
      "a step failed by the end of its session",
      "flow file edited",
      "flow file deleted",
      "reached the last step",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a marker that ignores the transition",
      laws: ["a-marker-moves-only-a-step-that-goes-on"],
      driver: driverWith({
        marker: async (target, { step }) => {
          const from = stepNamed(step, target.stepIndex);
          const before = await storedRun(target.stage);
          await askNext(target, from);
          const after = await storedRun(target.stage);
          return [
            {
              checkpoint: "marker",
              value: before.steps.length !== after.steps.length,
            },
          ];
        },
      }),
    },
    {
      name: "a failure never saved",
      laws: ["a-session-not-created-fails-its-step"],
      driver: driverWith({
        nextFails: (target) =>
          failed(target, {
            way: "is not saved",
            ask: () => askNext(target, target.stepIndex),
          }),
      }),
    },
    {
      name: "a restart that repairs nothing",
      laws: ["a-restart-takes-back-a-lost-hand-over"],
      driver: driverWith({
        restart: async ({ stage }) => {
          await stage.bed.sessions.onApplicationBootstrap();
          return [];
        },
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

exhaustiveSuite<History, Transition[], Action>(ORACLE, {
  starts: {
    "every step goes on": ["goes-on", "goes-on", "goes-on"],
    "a step that waits, then one that goes on": ["waits", "goes-on"],
  },
  actions: {
    "Next step": { kind: "next", run: 0, step: "own" },
    "Next step of the last session": { kind: "next", run: 1, step: "own" },
    "Next step from a later step": { kind: "next", run: 0, step: "later" },
    marker: { kind: "marker", run: 0, step: "own" },
    "marker of the last session": { kind: "marker", run: 1, step: "own" },
    "marker of an earlier step": { kind: "marker", run: 1, step: "earlier" },
    "Next step and its marker at once": { kind: "nextAndMarker", run: 0 },
    "Next step twice at once": { kind: "nextTwice", run: 0 },
    "Next step twice at once, the first not created": {
      kind: "nextTwiceFirstFails",
      run: 0,
    },
    "Next step, not created": {
      kind: "nextFails",
      run: 0,
      failing: "is saved",
    },
    "marker, not created, which is not saved": {
      kind: "markerFails",
      run: 0,
      failing: "is not saved",
    },
    "Next step, not created, which is not saved": {
      kind: "nextFails",
      run: 0,
      failing: "is not saved",
    },
    Retry: { kind: "retry" },
    "end the session": { kind: "end", run: 0 },
    "edit the flow": { kind: "editFlow" },
    "delete the flow": { kind: "deleteFlow" },
    restart: { kind: "restart" },
  },
  history: ({ start: transitions, actions }) => ({
    transitions,
    actions: [...actions],
  }),
  admissible: null,
  state: null,
});
