import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowChildRunOverException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import { nullWhenEndedWell } from "@repo/core/test-utils/ended-well-refusal";
import {
  forgetRuns,
  launchedFlow,
  openSequenceBed,
  type SequenceBed,
  settledRuns,
} from "@repo/core/test-utils/flow-sequence-testing";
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
import * as fc from "fast-check";
import { afterAll } from "vitest";

type Start = "one" | "each";

type Action =
  | { kind: "child script ends"; ok: boolean }
  | { kind: "child stopped" }
  | { kind: "child skipped" }
  | { kind: "child retried" }
  | { kind: "child restarted" }
  | { kind: "parent script ends"; ok: boolean }
  | { kind: "parent stopped" }
  | { kind: "parent paused" }
  | { kind: "parent resumed" }
  | { kind: "parent retried" }
  | { kind: "parent skipped" }
  | { kind: "parent restarted" }
  | { kind: "app starts again" };

interface History {
  start: Start;
  actions: Action[];
}

interface Row {
  step: string;
  item: string | null;
  status: string;
}

interface Run {
  status: string;
  paused: boolean;
  rows: Row[];
}

interface Child extends Run {
  of: number;
  given: string;
}

interface World {
  start: Start;
  parent: Run;
  children: Child[];
  states: string[];
}

const ITEMS = ["careful", "terse"] as const;
const ALONE = "v1";

const FLOWS: Readonly<Record<string, string>> = {
  one: `steps:
  - flow: /final ${ALONE}
    id: final
  - run: ./scripts/check.sh
    id: after
`,
  each: `steps:
  - flow: /final \${{ item }}
    id: final
    foreach: |
      ${ITEMS.join("\n      ")}
  - run: ./scripts/check.sh
    id: after
`,
  final: `inputs:
  version: { type: text, required: true }
steps:
  - run: ./scripts/tag.sh
    id: tag
`,
};

const LAWS: Law[] = [
  {
    id: "a-pass-or-an-item-plays-one-child",
    statement:
      "a flow step starts one child run with its argument, and a foreach one child per item, each once the one before is over",
    authority:
      'ADR-0228: "a new flow run of the same task is made from the frozen sub-flow, with `parent` naming the parent run and the step\'s seq", "each item gets its own child run, one after the other"',
  },
  {
    id: "the-step-ends-as-its-child-does",
    statement:
      "the parent stays on its step until its child is over, a child that fails or waits included; then the step, or its item, ends in success and the parent goes on",
    authority:
      "ADR-0228: \"A child's steps run and hold like those of any run; once it is over, the parent's flow step, or its item, ends with its status, success or failed, and the parent goes on or waits\"",
  },
  {
    id: "a-stopped-child-stops-its-parent",
    statement:
      "Stop on a child ends it and its parent, both canceled, whatever items are left",
    authority:
      'ADR-0241: "Stopping a child run stops its parent", "The parent is canceled, not failed: the user ended the work"',
  },
  {
    id: "a-stopped-parent-stops-its-child",
    statement:
      "Stop ends the parent and its child, both canceled, and what was over keeps its status",
    authority:
      'ADR-0228: "A stopped parent stops each child run not yet over, so nothing goes on running for a run the user ended"; ADR-0216: "Stop cancels the unfinished step runs"',
  },
  {
    id: "a-pause-leaves-the-child-alone",
    statement:
      "Pause lets the child play to its end and holds the step after the flow step until the parent is resumed",
    authority:
      'ADR-0216: "Pause holds a run before its next step", "the step under way ends as it would"',
  },
  {
    id: "a-rerun-step-gets-a-new-child",
    statement:
      "Retry plays a failed or interrupted step of a still parent again in the same step run, and starts no child for a flow step that ended well before a pause; a restart plays the flow step in a new round with a child of its own; both are refused while the step runs",
    authority:
      'ADR-0228: "The child of a flow step is the latest one started since the step was last rerun"; ADR-0216: "Retry reruns the same step run at the same round", "A restart is refused while a step runs, and reopens a run that ended"; flow GLOSSARY "Rerun the step": "Refused on a step that ended well when its run only waits because it is **Paused**"',
  },
  {
    id: "an-over-child-never-plays-alone",
    statement:
      "a restart of a child run that is over is refused and changes nothing, whether its parent went on, waits or ended",
    authority:
      'ADR-0228: "A child run that is over is played again only through its parent"; flow GLOSSARY "Restart from a step": "Refused while a step runs, and on a **Child run** that is over"',
  },
  {
    id: "a-skip-starts-no-child",
    statement:
      "Skip leaves a parent that waits on its child, and ends its failed step below the flow step without starting a child",
    authority:
      'ADR-0216: "Skip ends the step run as skipped, with empty outputs, and goes on to the step below it in the file"; ADR-0228: "once it is over, the parent\'s flow step, or its item, ends with its status"',
  },
  {
    id: "a-restart-keeps-parent-and-child",
    statement:
      "when the app starts again, a run found on a script is interrupted, a parent still waits on its child, and no child run is started twice",
    authority:
      'ADR-0216: "At start-up, a step found running with no process is Interrupted"; ADR-0228: "on a restart, a parent still on a flow step whose child ended, or never started, is caught up"',
  },
];

const LIMITS = [
  "A flow step alone or with two items, whose sub-flow is one script, then a script; one task, SQLite in memory, git and the disks faked.",
  "The app starting again is FlowService's own start in the same process, once everything asked before has settled; a save cut off half-way is the fault scenarios'.",
  "A flow step that failed, whose Retry starts a new child run, is the hand specs': no step fails here with its child gone.",
].join(" ");

const OVER_CHILD_RESTARTED = "over child restarted";
const REFUSED = "refused";

const OVER: ReadonlySet<string> = new Set(["success", "canceled"]);

function isOver({ status }: Run): boolean {
  return OVER.has(status);
}

function checkpointOf(
  action: Action,
  child: { status: string } | null,
): string {
  return action.kind === "child restarted" &&
    child !== null &&
    OVER.has(child.status)
    ? OVER_CHILD_RESTARTED
    : action.kind;
}

function lastOf(run: Run): Row {
  const row = run.rows.at(-1);
  if (row === undefined) throw new Error("the model plays no step");
  return row;
}

function playOf({ rows }: Run): Row {
  const row = rows.findLast(({ item }) => item === null);
  if (row === undefined) throw new Error("the model plays no step");
  return row;
}

function childStarts(world: World): void {
  const { rows } = world.parent;
  world.children.push({
    of: rows.length - 1,
    given: lastOf(world.parent).item ?? ALONE,
    status: "running",
    paused: false,
    rows: [{ step: "tag", item: null, status: "running" }],
  });
}

function itemStarts(world: World, item: string): void {
  world.parent.rows.push({ step: "final", item, status: "running" });
  childStarts(world);
}

function flowStepStarts(world: World): void {
  world.parent.status = "running";
  world.parent.rows.push({ step: "final", item: null, status: "running" });
  if (world.start === "each") itemStarts(world, ITEMS[0]);
  else childStarts(world);
}

function goesBelow(world: World): void {
  const { parent } = world;
  if (parent.paused) {
    parent.status = "waiting";
    world.states.push("held by the pause");
    return;
  }
  parent.status = "running";
  parent.rows.push({ step: "after", item: null, status: "running" });
}

function endsUnfinished({ rows }: Run): void {
  for (const row of rows) {
    if (!OVER.has(row.status) && row.status !== "failed") {
      row.status = "canceled";
    }
  }
}

function liveChild({ children }: World): Child | null {
  const child = children.at(-1);
  return child === undefined || isOver(child) ? null : child;
}

function childSucceeds(world: World): void {
  const { parent } = world;
  const child = liveChild(world);
  if (child === null) return;
  child.status = "success";
  const row = lastOf(parent);
  row.status = "success";
  if (row.item === ITEMS[0]) {
    itemStarts(world, ITEMS[1]);
    world.states.push("the next item");
    return;
  }
  playOf(parent).status = "success";
  goesBelow(world);
  world.states.push("past the flow step");
}

function isStopped(run: Run): boolean {
  return (
    run.status === "interrupted" ||
    (run.status === "waiting" && lastOf(run).status === "failed")
  );
}

const PLAYED: Handlers<Action, World, void> = {
  "child script ends": (world, { ok }) => {
    const child = liveChild(world);
    if (child?.status !== "running") return;
    lastOf(child).status = ok ? "success" : "failed";
    if (ok) {
      childSucceeds(world);
      return;
    }
    child.status = "waiting";
    world.states.push("a child that waits on its failure");
  },
  "child stopped": (world) => {
    const child = liveChild(world);
    if (child === null) return;
    for (const run of [child, world.parent]) {
      endsUnfinished(run);
      run.status = "canceled";
      run.paused = false;
    }
    world.states.push("a parent stopped with its child");
  },
  "child skipped": (world) => {
    const child = liveChild(world);
    if (child === null || !isStopped(child)) return;
    lastOf(child).status = "canceled";
    childSucceeds(world);
    world.states.push("a child skipped to its end");
  },
  "child retried": (world) => {
    const child = liveChild(world);
    if (child === null || !isStopped(child)) return;
    lastOf(child).status = "running";
    child.status = "running";
    world.states.push("a child retried");
  },
  "child restarted": (world) => {
    const child = liveChild(world);
    if (child === null) {
      world.states.push("a restart refused on a child that is over");
      return;
    }
    if (child.status === "running") return;
    endsUnfinished(child);
    child.status = "running";
    child.rows.push({ step: "tag", item: null, status: "running" });
    world.states.push("a child restarted");
  },
  "parent script ends": ({ parent, states }, { ok }) => {
    const row = lastOf(parent);
    if (row.step !== "after" || row.status !== "running") return;
    row.status = ok ? "success" : "failed";
    parent.status = ok ? "success" : "waiting";
    parent.paused &&= !ok;
    if (ok) states.push("played to the end");
  },
  "parent stopped": (world) => {
    const { parent } = world;
    if (isOver(parent)) return;
    endsUnfinished(parent);
    parent.status = "canceled";
    parent.paused = false;
    const child = liveChild(world);
    if (child === null) return;
    endsUnfinished(child);
    child.status = "canceled";
    world.states.push("a child stopped with its parent");
  },
  "parent paused": (world) => {
    if (isOver(world.parent)) return;
    world.parent.paused = true;
    if (liveChild(world) !== null) {
      world.states.push("a parent paused while its child plays");
    }
  },
  "parent resumed": (world) => {
    const { parent } = world;
    const isHeld =
      parent.paused &&
      parent.status === "waiting" &&
      lastOf(parent).status !== "failed";
    parent.paused = false;
    if (isHeld) goesBelow(world);
  },
  "parent retried": (world) => {
    const { parent } = world;
    if (parent.status !== "waiting" && parent.status !== "interrupted") return;
    if (lastOf(parent).status === "success") {
      world.states.push("a Retry refused after a step that ended well");
      return;
    }
    lastOf(parent).status = "running";
    playOf(parent).status = "running";
    parent.status = "running";
    if (lastOf(parent).step !== "final") return;
    childStarts(world);
  },
  "parent skipped": (world) => {
    const { parent } = world;
    if (!isStopped(parent)) return;
    const row = lastOf(parent);
    row.status = "canceled";
    playOf(parent).status = "canceled";
    if (row.step === "after") {
      parent.status = "success";
      parent.paused = false;
      return;
    }
    goesBelow(world);
  },
  "parent restarted": (world) => {
    const { parent } = world;
    if (parent.status === "running") return;
    endsUnfinished(parent);
    parent.paused = false;
    flowStepStarts(world);
    world.states.push("a new round");
  },
  "app starts again": (world) => {
    const isOnScript = lastOf(world.parent).step === "after";
    const run = isOnScript ? world.parent : liveChild(world);
    if (run?.status !== "running") return;
    run.status = "interrupted";
    lastOf(run).status = "interrupted";
    world.states.push(
      isOnScript ? "a parent interrupted" : "a child interrupted",
    );
  },
};

function shownWorld({ parent, children }: World): object {
  return structuredClone({ parent, children });
}

function simulate({ start, actions }: History): {
  world: World;
  observations: Observation[];
} {
  const world: World = {
    start,
    parent: { status: "running", paused: false, rows: [] },
    children: [],
    states: [],
  };
  flowStepStarts(world);
  const observations: Observation[] = [
    { checkpoint: "launched", value: shownWorld(world) },
  ];
  for (const action of actions) {
    const checkpoint = checkpointOf(action, world.children.at(-1) ?? null);
    dispatch(PLAYED, { subject: world, action });
    if (checkpoint === OVER_CHILD_RESTARTED) {
      observations.push({ checkpoint, value: REFUSED });
    }
    observations.push({ checkpoint, value: shownWorld(world) });
  }
  return { world, observations };
}

interface Stage {
  bed: SequenceBed;
  parent: FlowRunAggregate;
  child: FlowRunAggregate | null;
}

let opened: Promise<SequenceBed> | null = null;

afterAll(async () => {
  await (await opened)?.flows.module.close();
});

function shownRun(run: FlowRunAggregate): Run {
  return {
    status: run.status,
    paused: run.isPaused(),
    rows: run.steps.map(({ stepId, item, status }) => ({
      step: stepId,
      item: item === null ? null : (ITEMS[item.index] ?? null),
      status,
    })),
  };
}

function worldOf(runs: readonly FlowRunAggregate[]): object {
  const parent = runs.find((run) => run.parent() === null);
  return {
    parent: parent === undefined ? null : shownRun(parent),
    children: runs
      .filter((run) => run.parent() !== null)
      .map((run) => ({
        of: run.parent()?.seq ?? null,
        given: run.snapshot.argument,
        ...shownRun(run),
      })),
  };
}

function stageOf(bed: SequenceBed, runs: readonly FlowRunAggregate[]): Stage {
  const parent = runs.find((run) => run.parent() === null);
  const child = runs.findLast((run) => run.parent() !== null) ?? null;
  if (parent === undefined) throw new Error("the launch recorded no run");
  return { bed, parent, child };
}

function currentOf(run: FlowRunAggregate): { runId: string; seq: number } {
  return { runId: run.id, seq: run.currentStep()?.seq ?? 0 };
}

function refusedWhenOver(error: unknown): string {
  if (error instanceof FlowChildRunOverException) return REFUSED;
  throw error;
}

async function scriptEnds(
  { bed }: Stage,
  { run, ok }: { run: FlowRunAggregate | null; ok: boolean },
): Promise<void> {
  if (run === null) return;
  await bed.service.scriptStepEnded({
    ...currentOf(run),
    status: ok ? "success" : "failed",
    outputs: {},
  });
}

const DRIVE: Handlers<Action, Stage, Promise<unknown>> = {
  "child script ends": (stage, { ok }) =>
    scriptEnds(stage, { run: stage.child, ok }),
  "child stopped": async ({ bed, child }) =>
    child === null ? null : bed.control.stop(child.id),
  "child skipped": async ({ bed, child }) =>
    child === null ? null : bed.control.skip(currentOf(child)),
  "child retried": async ({ bed, child }) =>
    child === null ? null : bed.service.rerunStep(currentOf(child)),
  "child restarted": async ({ bed, child }) =>
    child === null
      ? null
      : bed.control
          .restart({ runId: child.id, index: 0, args: null })
          .catch(refusedWhenOver),
  "parent script ends": (stage, { ok }) =>
    scriptEnds(stage, { run: stage.parent, ok }),
  "parent stopped": ({ bed, parent }) => bed.control.stop(parent.id),
  "parent paused": ({ bed, parent }) => bed.control.pause(parent.id),
  "parent resumed": ({ bed, parent }) => bed.control.resume(parent.id),
  "parent retried": ({ bed, parent }) =>
    bed.service.rerunStep(currentOf(parent)).catch(nullWhenEndedWell),
  "parent skipped": ({ bed, parent }) => bed.control.skip(currentOf(parent)),
  "parent restarted": ({ bed, parent }) =>
    bed.control.restart({ runId: parent.id, index: 0, args: null }),
  "app starts again": ({ bed }) => bed.service.onApplicationBootstrap(),
};

function driverWith(heard: (action: Action) => Action | null): Driver<History> {
  return async ({ start, actions }, observe) => {
    opened ??= openSequenceBed({
      flows: FLOWS,
      scripts: ["scripts/check.sh", "scripts/tag.sh"],
      skills: [],
    });
    const bed = await opened;
    try {
      await launchedFlow(bed, start);
      let runs = await settledRuns(bed);
      observe("launched", worldOf(runs));
      for (const action of actions) {
        bed.flows.clock.advance(1000);
        const asked = heard(action);
        const stage = stageOf(bed, runs);
        const checkpoint = checkpointOf(action, stage.child);
        if (asked !== null) {
          const answer = await dispatch(DRIVE, {
            subject: stage,
            action: asked,
          });
          if (answer === REFUSED) observe(checkpoint, REFUSED);
          runs = await settledRuns(bed);
        }
        observe(checkpoint, worldOf(runs));
      }
    } finally {
      await forgetRuns(bed);
    }
  };
}

const EVERY: Readonly<Record<string, Action>> = {
  "the child ends well": { kind: "child script ends", ok: true },
  "the child fails": { kind: "child script ends", ok: false },
  "the child is stopped": { kind: "child stopped" },
  "Skip in the child": { kind: "child skipped" },
  "Retry in the child": { kind: "child retried" },
  "Restart in the child": { kind: "child restarted" },
  "the step after ends well": { kind: "parent script ends", ok: true },
  "the step after fails": { kind: "parent script ends", ok: false },
  "Stop the parent": { kind: "parent stopped" },
  "Pause the parent": { kind: "parent paused" },
  "Resume the parent": { kind: "parent resumed" },
  "Retry in the parent": { kind: "parent retried" },
  "Skip in the parent": { kind: "parent skipped" },
  "Restart the parent": { kind: "parent restarted" },
  "the app starts again": { kind: "app starts again" },
};

function actionsOf(...names: string[]): Action[] {
  return names.map((name) => {
    const action = EVERY[name];
    if (action === undefined) throw new Error(`No action is called ${name}`);
    return action;
  });
}

function deafTo(kind: Action["kind"]): Driver<History> {
  return driverWith((action) => (action.kind === kind ? null : action));
}

const ORACLE: Oracle<History> = {
  name: "a flow run and its child runs",
  owns: [
    "packages/core/src/modules/flow/services/sub-flow/sub-flow.service.ts",
    "packages/core/src/modules/flow/domain/services/sub-flow/sub-flow.domain-service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    launched: "a-pass-or-an-item-plays-one-child",
    "child script ends": "the-step-ends-as-its-child-does",
    "child stopped": "a-stopped-child-stops-its-parent",
    "child skipped": "the-step-ends-as-its-child-does",
    "child retried": "the-step-ends-as-its-child-does",
    "child restarted": "the-step-ends-as-its-child-does",
    [OVER_CHILD_RESTARTED]: "an-over-child-never-plays-alone",
    "parent script ends": "the-step-ends-as-its-child-does",
    "parent stopped": "a-stopped-parent-stops-its-child",
    "parent paused": "a-pause-leaves-the-child-alone",
    "parent resumed": "a-pause-leaves-the-child-alone",
    "parent retried": "a-rerun-step-gets-a-new-child",
    "parent restarted": "a-rerun-step-gets-a-new-child",
    "parent skipped": "a-skip-starts-no-child",
    "app starts again": "a-restart-keeps-parent-and-child",
  },
  histories: fc.record({
    start: fc.constantFrom<Start>("one", "each"),
    actions: fc.array(
      fc.oneof(
        {
          weight: 1,
          arbitrary: fc.constantFrom(...actionsOf("the child ends well")),
        },
        { weight: 4, arbitrary: fc.constantFrom(...Object.values(EVERY)) },
      ),
      { maxLength: 16 },
    ),
  }),
  constructed: {
    "an item fails, waits, then ends": {
      start: "each",
      actions: actionsOf(
        "the child fails",
        "the app starts again",
        "Retry in the child",
        "the child ends well",
        "the child fails",
        "Skip in the child",
        "the app starts again",
        "Retry in the parent",
        "the step after ends well",
        "Restart the parent",
      ),
    },
    "a child stopped, its parent restarted, then stopped with it": {
      start: "one",
      actions: actionsOf(
        "the child is stopped",
        "the app starts again",
        "Restart the parent",
        "the app starts again",
        "Restart in the child",
        "Stop the parent",
        "Restart the parent",
        "the child is stopped",
        "Skip in the parent",
      ),
    },
    "a child over, then restarted alone, before and after its parent ends": {
      start: "each",
      actions: actionsOf(
        "the child ends well",
        "the child ends well",
        "Restart in the child",
        "the step after ends well",
        "Restart in the child",
        "Restart the parent",
        "Stop the parent",
        "Restart in the child",
      ),
    },
    "a parent held by its pause, its flow step not played again": {
      start: "one",
      actions: actionsOf(
        "Pause the parent",
        "the child ends well",
        "Retry in the parent",
        "Resume the parent",
        "the step after ends well",
      ),
    },
    "a parent paused while an item plays": {
      start: "each",
      actions: actionsOf(
        "Pause the parent",
        "the child ends well",
        "the child ends well",
        "the app starts again",
        "Resume the parent",
        "the step after fails",
        "Skip in the parent",
      ),
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((action) => action),
  reach: {
    states: [
      "held by the pause",
      "a parent stopped with its child",
      "the next item",
      "past the flow step",
      "a child that waits on its failure",
      "a child skipped to its end",
      "a child retried",
      "a child restarted",
      "a restart refused on a child that is over",
      "played to the end",
      "a child stopped with its parent",
      "a parent paused while its child plays",
      "a Retry refused after a step that ended well",
      "a new round",
      "a parent interrupted",
      "a child interrupted",
    ],
    classify: (history) => simulate(history).world.states,
  },
  calibrations: [
    {
      name: "a child that never tells how it ended",
      laws: ["the-step-ends-as-its-child-does"],
      driver: deafTo("child script ends"),
    },
    {
      name: "a restart of a child that is over, dropped without a word",
      laws: ["an-over-child-never-plays-alone"],
      driver: deafTo("child restarted"),
    },
    {
      name: "a Stop the child does not hear",
      laws: ["a-stopped-parent-stops-its-child"],
      driver: deafTo("parent stopped"),
    },
    {
      name: "a pause nobody hears",
      laws: ["a-pause-leaves-the-child-alone"],
      driver: deafTo("parent paused"),
    },
    {
      name: "a Retry that plays nothing",
      laws: ["a-rerun-step-gets-a-new-child"],
      driver: deafTo("parent retried"),
    },
    {
      name: "a restart that interrupts nothing",
      laws: ["a-restart-keeps-parent-and-child"],
      driver: deafTo("app starts again"),
    },
  ],
};

oracleSuite(ORACLE, { runs: 60 });

exhaustiveSuite<History, Start, Action>(ORACLE, {
  starts: { "a flow step alone": "one", "a flow step of two items": "each" },
  actions: EVERY,
  history: ({ start, actions }) => ({ start, actions: [...actions] }),
  admissible: null,
  state: {
    model: (history) => {
      const { states: _states, ...world } = simulate(history).world;
      return world;
    },
    observed: (trace) => trace.at(-1)?.value ?? null,
  },
});
