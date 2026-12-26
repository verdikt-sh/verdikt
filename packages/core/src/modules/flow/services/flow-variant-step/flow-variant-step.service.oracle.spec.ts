import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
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
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

type End = "first" | "last";

type Action =
  | { kind: "next step"; of: End }
  | { kind: "reply ends"; of: End }
  | { kind: "prompt" }
  | { kind: "script ends"; ok: boolean; choice: string }
  | { kind: "the user writes" }
  | { kind: "conflict solved" }
  | { kind: "answered" }
  | { kind: "retry" }
  | { kind: "skip" }
  | { kind: "stop" }
  | { kind: "pause" }
  | { kind: "resume" }
  | { kind: "restart" }
  | { kind: "app starts again" }
  | { kind: "session refused"; nth: number }
  | { kind: "git refuses" }
  | { kind: "git fails once it wrote" };

interface History {
  flow: Flow;
  actions: Action[];
}

interface Troubles {
  refusedIn: number | null;
  gitRefuses: boolean;
  writeFails: boolean;
}

interface Stage {
  bed: SequenceBed;
  taskId: string;
  runs: readonly FlowRunAggregate[];
  troubles: Troubles;
  written: string[];
}

const PARTS = `steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: |
      api
      web
    workspace: own
  - merge: all
  - run: ./scripts/ship.sh
    id: ship
`;

const FLOWS = {
  lanes: PARTS,
  apart: PARTS,
  variants: `steps:
  - skill: implement
  - skill: review
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one?
  - skill: review
    id: after
`,
  judged: `steps:
  - run: ./scripts/part.sh
    id: try
    foreach: |
      careful
      terse
  - run: ./scripts/judge.sh
    id: judge
    outputs:
      choice: { type: text }
  - choose: \${{ steps.try.outputs }}
    id: pick
    answer: \${{ steps.judge.outputs.choice }}
  - run: ./scripts/ship.sh
    id: ship
`,
  twins: `inputs:
  parts:
    type: list
    default: |
      api
      api
steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: \${{ inputs.parts }}
    workspace: own
  - merge: all
`,
  crowd: `inputs:
  parts:
    type: list
    default: |
      one
      two
      three
      four
      five
      six
      seven
steps:
  - skill: implement
  - skill: review
    id: parts
    foreach: \${{ inputs.parts }}
    workspace: own
  - merge: all
`,
  nothing: `inputs:
  parts:
    type: list
    default: ""
steps:
  - run: ./scripts/part.sh
    id: parts
    foreach: \${{ inputs.parts }}
  - skill: review
  - run: ./scripts/part.sh
    id: again
    foreach: \${{ inputs.parts }}
  - skill: review
    id: last
`,
  child: `steps:
  - skill: implement
  - flow: /final
    id: final
  - skill: review
`,
  final: `steps:
  - skill: review
`,
} as const;

type Flow = Exclude<keyof typeof FLOWS, "final">;

const RUNS_FOR = "a-running-run-always-has-something-it-waits-for";
const SESSIONS = "a-live-step-names-a-session-that-exists";
const KEPT = "a-variant-set-aside-is-never-played-again";
const WRITTEN = "what-the-user-wrote-is-never-lost";
const UNSKIPPED = "no-unresolved-marker-is-left-by-a-skip";
const PART = "part-2.ts";

const LAWS: Law[] = [
  {
    id: RUNS_FOR,
    statement:
      "once everything settled, a running run has a step that plays: a script, a session that exists or a child run not over; it never waits for a git answer that will not come",
    authority:
      'ADR-0202: "A run is `running` when its current step starts"; ADR-0216: "A failed step stops its run", "At start-up, a step found running with no process is Interrupted"; ADR-0224: "A request asked twice finds its work already done and answers the same"',
  },
  {
    id: SESSIONS,
    statement:
      "a step that is not over holds a session that exists, or none when it could not be created",
    authority:
      'ADR-0240: "A next step whose session cannot be created is therefore kept, failed", "Start-up still takes back a step the app left before its session was created"',
  },
  {
    id: KEPT,
    statement:
      "a variant or a lane that ended a success, its work not refused by git, keeps that status and its session, whatever becomes of the ones after it",
    authority:
      'ADR-0224: "After each variant, whatever its end, its changes are set aside"; ADR-0226: "Retry plays every failed lane again"; ADR-0216: "Retry reruns the same step run"',
  },
  {
    id: WRITTEN,
    statement:
      "what the user wrote in the task's files while lanes play or merge stays there, whatever is merged, retried or asked again after it",
    authority:
      'ADR-0226: "merges them in file order, with no agent, into the task\'s worktree as uncommitted changes", "A merge git or the documents failed on starts, on Retry, from the files as they are at that moment, so what the user wrote since is kept"',
  },
  {
    id: UNSKIPPED,
    statement:
      "a Skip never takes a run past a merge step while a conflict marker is in the task's files",
    authority:
      'ADR-0226: "Skip is refused while the conflict of a lane is written in the task\'s files and not resolved"',
  },
];

const LIMITS = [
  "Eight flows, one task, SQLite in memory; git and the disks answer at once, and a session exists without a claude.",
  "What a run becomes is not foretold here: the aggregate oracles do; this one says only what must be true of every run at rest.",
].join(" ");

const CHECKED = [RUNS_FOR, SESSIONS, KEPT, WRITTEN, UNSKIPPED];

const MARKER = /^(?:<<<<<<<|=======|>>>>>>>)/u;

const PERSON = {
  kind: "person" as const,
  by: null,
  via: null,
  note: null,
  script: null,
};

let opened: Promise<SequenceBed> | null = null;
let troubles: Troubles = {
  refusedIn: null,
  gitRefuses: false,
  writeFails: false,
};

function troubled(bed: SequenceBed): SequenceBed {
  const sessions = bed.flows.module.get(SessionService);
  const create = sessions.create.bind(sessions);
  vi.spyOn(sessions, "create").mockImplementation((session, step) => {
    if (troubles.refusedIn !== null) {
      troubles.refusedIn -= 1;
      if (troubles.refusedIn === 0) {
        troubles.refusedIn = null;
        return Promise.reject(new Error("no session"));
      }
    }
    return create(session, step);
  });
  const { git } = bed.flows;
  const snapshot = git.snapshot.bind(git);
  vi.spyOn(git, "snapshot").mockImplementation((input) => {
    if (!troubles.gitRefuses) return snapshot(input);
    troubles.gitRefuses = false;
    return Promise.resolve(null);
  });
  const writeTree = git.writeTree.bind(git);
  vi.spyOn(git, "writeTree").mockImplementation(async (input) => {
    const isWritten = await writeTree(input);
    if (!troubles.writeFails) return isWritten;
    troubles.writeFails = false;
    return false;
  });
  return bed;
}

async function openBed(): Promise<SequenceBed> {
  return troubled(
    await openSequenceBed({
      flows: FLOWS,
      scripts: ["scripts/part.sh", "scripts/judge.sh", "scripts/ship.sh"],
      skills: ["implement", "review"],
    }),
  );
}

afterAll(async () => {
  await (await opened)?.flows.module.close();
});

function parentOf(runs: readonly FlowRunAggregate[]): FlowRunAggregate {
  const run = runs.find((one) => one.parent() === null);
  if (run === undefined) throw new Error("the launch recorded no run");
  return run;
}

function playedIn(runs: readonly FlowRunAggregate[]): FlowRunAggregate {
  return runs.findLast((run) => !run.isOver()) ?? parentOf(runs);
}

function liveIn(
  runs: readonly FlowRunAggregate[],
  isLive: (step: StepRunEntity, run: FlowRunAggregate) => boolean,
): { run: FlowRunAggregate; steps: StepRunEntity[] } {
  const run = playedIn(runs);
  const steps = run
    .liveSeqs()
    .flatMap((seq) => run.stepAt(seq) ?? [])
    .filter((step) => isLive(step, run));
  return { run, steps };
}

function talkingAt(
  { runs }: Stage,
  of: End,
): { sessionId: string; seq: number } | null {
  const { steps } = liveIn(runs, ({ sessionId }) => sessionId !== null);
  const step = steps.at(of === "first" ? 0 : -1);
  return !step?.sessionId ? null : { sessionId: step.sessionId, seq: step.seq };
}

async function writesIn(
  { bed, taskId, runs }: Stage,
  seq: number,
): Promise<void> {
  const run = playedIn(runs);
  if (!run.isLaneAt(seq)) return;
  const lane = await bed.flows.module
    .get(WorktreeService)
    .laneAt({ taskId, runId: run.id, seq });
  if (lane === null) return;
  const files = bed.flows.git.filesOf(lane.path);
  const path =
    run.snapshot.name === "apart" ? `part-${String(seq)}.ts` : "app.ts";
  files.set(path, `${files.get(path) ?? ""}lane ${String(seq)}\n`);
}

async function taskFiles({
  bed,
  taskId,
}: Pick<Stage, "bed" | "taskId">): Promise<Map<string, string>> {
  const place = await bed.flows.module.get(WorktreeService).placeOf(taskId);
  return bed.flows.git.filesOf(place?.path ?? "");
}

const DRIVE: Handlers<Action, Stage, Promise<unknown>> = {
  "next step": async (stage, { of }) => {
    const at = talkingAt(stage, of);
    if (at === null) return;
    await writesIn(stage, at.seq);
    await stage.bed.service.next({ sessionId: at.sessionId, fromStep: at.seq });
  },
  "reply ends": async ({ bed, ...stage }, { of }) => {
    const at = talkingAt({ bed, ...stage }, of);
    if (at === null) return;
    await bed.service.replyEnded({
      sessionId: at.sessionId,
      lastAssistantMessage: "Done.",
      stepIndex: at.seq,
    });
  },
  prompt: async (stage) => {
    const at = talkingAt(stage, "last");
    if (at === null) return;
    await stage.bed.service.workStarted(at.sessionId, at.seq);
  },
  "script ends": async ({ bed, runs }, { ok, choice }) => {
    const { run, steps } = liveIn(
      runs,
      (step, of) =>
        step.status === "running" &&
        of.path().snapshotStep(step.seq)?.kind === "script",
    );
    const [step] = steps;
    if (step === undefined) return;
    await bed.service.scriptStepEnded({
      runId: run.id,
      seq: step.seq,
      status: ok ? "success" : "failed",
      outputs: ok ? { choice } : {},
    });
  },
  "conflict solved": async (stage) => {
    const files = await taskFiles(stage);
    for (const [path, text] of files) {
      const kept = text.split("\n").filter((line) => !MARKER.test(line));
      files.set(path, kept.join("\n"));
    }
  },
  "the user writes": async (stage) => {
    const files = await taskFiles(stage);
    if (parentOf(stage.runs).snapshot.name !== "apart" || !files.has(PART)) {
      return;
    }
    const text = `by hand ${String(stage.written.length)}\n`;
    files.set(PART, text);
    stage.written.splice(0, stage.written.length, text);
  },
  answered: async ({ bed, runs }) => {
    const run = parentOf(runs);
    await bed.flows.module.get(FlowStepAnswerService).answered({
      runId: run.id,
      seq: run.currentStep()?.seq ?? 0,
      answer: "careful",
      fields: {},
      answerer: PERSON,
    });
  },
  retry: async ({ bed, runs }) => {
    const run = playedIn(runs);
    await bed.service
      .rerunStep({ runId: run.id, seq: run.currentStep()?.seq ?? 0 })
      .catch(nullWhenEndedWell);
  },
  skip: async ({ bed, runs }) => {
    const run = playedIn(runs);
    await bed.control.skip({
      runId: run.id,
      seq: run.currentStep()?.seq ?? 0,
    });
  },
  stop: ({ bed, runs }) => bed.control.stop(parentOf(runs).id),
  pause: ({ bed, runs }) => bed.control.pause(playedIn(runs).id),
  resume: ({ bed, runs }) => bed.control.resume(playedIn(runs).id),
  restart: ({ bed, runs }) =>
    bed.control.restart({
      runId: parentOf(runs).id,
      index: Math.min(1, parentOf(runs).steps.length - 1),
      args: null,
    }),
  "app starts again": ({ bed }) => bed.service.onApplicationBootstrap(),
  "session refused": (stage, { nth }) => {
    stage.troubles.refusedIn = nth;
    return Promise.resolve();
  },
  "git fails once it wrote": (stage) => {
    stage.troubles.writeFails = true;
    return Promise.resolve();
  },
  "git refuses": (stage) => {
    stage.troubles.gitRefuses = true;
    return Promise.resolve();
  },
};

async function existsIn(
  bed: SequenceBed,
  sessionId: string | null,
): Promise<boolean> {
  const sessions = bed.flows.module.get(SessionService);
  return sessionId !== null && (await sessions.titleOf(sessionId)) !== null;
}

function hasLiveChild(
  runs: readonly FlowRunAggregate[],
  { run, seq }: { run: FlowRunAggregate; seq: number },
): boolean {
  return runs.some((one) => {
    const parent = one.parent();
    return parent?.runId === run.id && parent.seq === seq && !one.isOver();
  });
}

async function isPlaying(
  { bed, runs }: Stage,
  { run, step }: { run: FlowRunAggregate; step: StepRunEntity },
): Promise<boolean> {
  if (step.status !== "running" || step.items !== null) return false;
  const kind = run.path().snapshotStep(step.seq)?.kind;
  if (kind === "script") return true;
  if (kind === "flow") return hasLiveChild(runs, { run, seq: step.seq });
  return existsIn(bed, step.sessionId);
}

async function idleRuns(stage: Stage): Promise<object[]> {
  const idle = [];
  for (const run of stage.runs) {
    if (run.status !== "running") continue;
    const playing = [];
    for (const step of run.steps) {
      if (await isPlaying(stage, { run, step })) playing.push(step.seq);
    }
    if (playing.length === 0) {
      idle.push({
        run: run.snapshot.name,
        asks: run.variantRequest()?.kind ?? null,
        steps: run.steps.map(({ stepId, status }) => `${stepId} ${status}`),
      });
    }
  }
  return idle;
}

async function lostSessions({ bed, runs }: Stage): Promise<object[]> {
  const lost = [];
  for (const run of runs) {
    for (const { seq, stepId, status, sessionId, endedAt } of run.steps) {
      if (
        endedAt === null &&
        sessionId !== null &&
        !(await existsIn(bed, sessionId))
      ) {
        lost.push({ run: run.snapshot.name, seq, step: stepId, status });
      }
    }
  }
  return lost;
}

function succeededItems(runs: readonly FlowRunAggregate[]): Set<string> {
  return new Set(
    runs.flatMap((run) =>
      run.steps
        .filter(
          ({ item, status, failure }) =>
            item !== null && status === "success" && failure === null,
        )
        .map(({ seq, sessionId }) => `${run.id} ${String(seq)} ${sessionId}`),
    ),
  );
}

function replayedItems(
  before: ReadonlySet<string>,
  runs: readonly FlowRunAggregate[],
): string[] {
  const now = succeededItems(runs);
  return [...before]
    .filter((item) => !now.has(item))
    .map((item) => item.split(" ")[1] ?? "");
}

async function lostTexts(stage: Stage): Promise<string[]> {
  const text = (await taskFiles(stage)).get(PART) ?? "";
  return stage.written.filter((line) => !text.includes(line));
}

async function markedMerge(stage: Stage): Promise<string | null> {
  const run = playedIn(stage.runs);
  const play = run.currentPlay();
  const isMerge =
    play !== null &&
    !run.isOver() &&
    run.path().snapshotStep(play.seq)?.kind === "merge";
  if (!isMerge) return null;
  const files = await taskFiles(stage);
  return [...files.values()].some((text) => text.includes("<<<<<<<"))
    ? `${run.id} ${String(play.seq)}`
    : null;
}

function skippedPlays(runs: readonly FlowRunAggregate[]): string[] {
  return runs.flatMap((run) =>
    run.steps
      .filter(({ skippedAt }) => skippedAt !== null)
      .map(({ seq }) => `${run.id} ${String(seq)}`),
  );
}

type Deaf = (action: Action) => boolean;

type Hidden = (stage: Stage) => Promise<Stage>;

function driverWith(deaf: Deaf, hidden: Hidden): Driver<History> {
  return async ({ flow, actions }, observe) => {
    opened ??= openBed();
    const bed = await opened;
    troubles = { refusedIn: null, gitRefuses: false, writeFails: false };
    try {
      const taskId = await launchedFlow(bed, flow);
      const written: string[] = [];
      let runs = await settledRuns(bed);
      for (const action of actions) {
        bed.flows.clock.advance(1000);
        const before = succeededItems(runs);
        const stage = { bed, taskId, runs, troubles, written };
        const marked = action.kind === "skip" ? await markedMerge(stage) : null;
        if (!deaf(action)) {
          await dispatch(DRIVE, { subject: stage, action }).catch(() => null);
        }
        runs = await settledRuns(bed);
        const seen = await hidden({ bed, taskId, runs, troubles, written });
        observe(RUNS_FOR, await idleRuns(seen));
        observe(SESSIONS, await lostSessions(seen));
        observe(KEPT, replayedItems(before, seen.runs));
        observe(WRITTEN, await lostTexts(seen));
        observe(
          UNSKIPPED,
          skippedPlays(seen.runs).filter((play) => play === marked),
        );
      }
    } finally {
      await forgetRuns(bed);
    }
  };
}

const EVERY: Readonly<Record<string, Action>> = {
  "Next step in the first session": { kind: "next step", of: "first" },
  "Next step in the last session": { kind: "next step", of: "last" },
  "the reply of the last session ends": { kind: "reply ends", of: "last" },
  "a prompt in the last session": { kind: "prompt" },
  "the script ends well": { kind: "script ends", ok: true, choice: "careful" },
  "the script fails": { kind: "script ends", ok: false, choice: "" },
  "the judge names nobody": { kind: "script ends", ok: true, choice: "nobody" },
  "the user writes": { kind: "the user writes" },
  "the conflict is solved": { kind: "conflict solved" },
  "the choice is answered": { kind: "answered" },
  Retry: { kind: "retry" },
  Skip: { kind: "skip" },
  Stop: { kind: "stop" },
  Pause: { kind: "pause" },
  Resume: { kind: "resume" },
  Restart: { kind: "restart" },
  "the app starts again": { kind: "app starts again" },
  "the next session is refused": { kind: "session refused", nth: 1 },
  "the session after the next is refused": { kind: "session refused", nth: 2 },
  "git refuses its next snapshot": { kind: "git refuses" },
  "git fails once it wrote": { kind: "git fails once it wrote" },
};

function actionsOf(...names: string[]): Action[] {
  return names.map((name) => {
    const action = EVERY[name];
    if (action === undefined) throw new Error(`No action is called ${name}`);
    return action;
  });
}

function heardAll(): boolean {
  return false;
}

function shown(stage: Stage): Promise<Stage> {
  return Promise.resolve(stage);
}

const PLAYED_TO_A_CONFLICT = [
  "Next step in the first session",
  "Next step in the first session",
  "Next step in the first session",
] as const;

const ORACLE: Oracle<History> = {
  name: "every run of a flow at rest",
  owns: [
    "packages/core/src/modules/flow/services/flow-variant-step/flow-variant-step.service.ts",
    "packages/core/src/modules/flow/services/flow-script-step/flow-script-step.service.ts",
    "packages/core/src/modules/flow/services/flow-step-output/flow-step-output.service.ts",
    "packages/core/src/modules/flow/services/flow-run-notice/flow-run-notice.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: Object.fromEntries(CHECKED.map((id) => [id, id])),
  histories: fc.record({
    flow: fc.constantFrom<Flow>(
      "lanes",
      "apart",
      "variants",
      "judged",
      "twins",
      "crowd",
      "nothing",
      "child",
    ),
    actions: fc.array(
      fc.oneof(
        {
          weight: 2,
          arbitrary: fc.constantFrom(
            ...actionsOf(
              "Next step in the first session",
              "the script ends well",
              "the choice is answered",
              "Retry",
            ),
          ),
        },
        { weight: 3, arbitrary: fc.constantFrom(...Object.values(EVERY)) },
      ),
      { maxLength: 14 },
    ),
  }),
  constructed: {
    "a conflict, its session cut off, retried, then solved": {
      flow: "lanes",
      actions: actionsOf(
        ...PLAYED_TO_A_CONFLICT,
        "the app starts again",
        "Retry",
        "the conflict is solved",
        "the reply of the last session ends",
        "the script ends well",
      ),
    },
    "a conflict cut off, then a check git refuses, each skipped": {
      flow: "lanes",
      actions: actionsOf(
        ...PLAYED_TO_A_CONFLICT,
        "the app starts again",
        "Skip",
        "Retry",
        "git refuses its next snapshot",
        "the reply of the last session ends",
        "Skip",
      ),
    },
    "a merge that failed once it wrote its conflict, skipped": {
      flow: "lanes",
      actions: actionsOf(
        "Next step in the first session",
        "Next step in the first session",
        "git fails once it wrote",
        "Next step in the first session",
        "Skip",
      ),
    },
    "a check git refuses, asked again": {
      flow: "lanes",
      actions: actionsOf(
        ...PLAYED_TO_A_CONFLICT,
        "git refuses its next snapshot",
        "the conflict is solved",
        "the reply of the last session ends",
        "Retry",
      ),
    },
    "a merge that failed once it wrote, the user's text, then Retry": {
      flow: "apart",
      actions: actionsOf(
        "Next step in the first session",
        "Next step in the first session",
        "git fails once it wrote",
        "Next step in the first session",
        "the user writes",
        "Retry",
        "the conflict is solved",
        "the reply of the last session ends",
      ),
    },
    "the resolve session is refused": {
      flow: "lanes",
      actions: actionsOf(
        ...PLAYED_TO_A_CONFLICT.slice(1),
        "the next session is refused",
        "Next step in the first session",
        "Retry",
      ),
    },
    "lanes whose sessions are refused": {
      flow: "lanes",
      actions: actionsOf(
        "the next session is refused",
        "Next step in the first session",
        "Next step in the last session",
        "Retry",
      ),
    },
    "a variant whose session is refused, twice": {
      flow: "variants",
      actions: actionsOf(
        "the next session is refused",
        "Next step in the first session",
        "Next step in the first session",
        "the next session is refused",
        "Next step in the first session",
        "Retry",
        "Next step in the first session",
        "the choice is answered",
      ),
    },
    "a judge that names nobody": {
      flow: "judged",
      actions: actionsOf(
        "the script ends well",
        "the script ends well",
        "the judge names nobody",
        "Retry",
        "the app starts again",
        "Skip",
      ),
    },
    "lanes that cannot fork": {
      flow: "twins",
      actions: actionsOf(
        "Next step in the first session",
        "Retry",
        "the app starts again",
        "Skip",
      ),
    },
    "steps with no item": {
      flow: "nothing",
      actions: actionsOf("Next step in the first session", "Retry"),
    },
    "a child whose session is refused": {
      flow: "child",
      actions: actionsOf(
        "the next session is refused",
        "Next step in the first session",
        "Retry",
        "the app starts again",
        "Retry",
        "Next step in the first session",
      ),
    },
  },
  model: ({ actions }) =>
    actions.flatMap(() =>
      CHECKED.map((checkpoint) => ({
        checkpoint,
        value: [],
      })),
    ),
  driver: driverWith(heardAll, shown),
  reach: {
    states: [
      "lanes",
      "apart",
      "variants",
      "judged",
      "twins",
      "crowd",
      "nothing",
      "child",
    ],
    classify: ({ flow }) => [flow],
  },
  calibrations: [
    {
      name: "a conflict nobody sees",
      laws: [UNSKIPPED],
      driver: async (history, observe) => {
        const blind = vi
          .spyOn(FlowRunAggregate.prototype, "unresolvedConflict")
          .mockReturnValue(null);
        try {
          await driverWith(heardAll, shown)(history, observe);
        } finally {
          blind.mockRestore();
        }
      },
    },
    {
      name: "a git answer that never comes",
      laws: [RUNS_FOR],
      driver: async (history, observe) => {
        const { service } = await (opened ??= openBed());
        const lost = vi.spyOn(service, "variantsReady").mockResolvedValue(true);
        try {
          await driverWith(heardAll, shown)(history, observe);
        } finally {
          lost.mockRestore();
        }
      },
    },
  ],
};

oracleSuite(ORACLE, { runs: 60 });

interface Start {
  flow: Flow;
  played: Action[];
}

function after(flow: Flow, ...names: string[]): Start {
  return { flow, played: actionsOf(...names) };
}

exhaustiveSuite<History, Start, Action>(ORACLE, {
  starts: {
    "two lanes playing": after("lanes", "Next step in the first session"),
    "a conflict in its resolve session": after(
      "lanes",
      ...PLAYED_TO_A_CONFLICT,
    ),
    "one lane left, apart": after(
      "apart",
      "Next step in the first session",
      "Next step in the first session",
    ),
    "the last variant playing": after(
      "variants",
      "Next step in the first session",
      "Next step in the first session",
    ),
    "a judge about to choose": after(
      "judged",
      "the script ends well",
      "the script ends well",
    ),
    "two lanes of one name": after("twins", "Next step in the first session"),
    "too many lanes": after("crowd", "Next step in the first session"),
    "lists with no item": after("nothing"),
    "a child run playing": after("child", "Next step in the first session"),
    "variants not started": after("variants"),
    "lanes not started": after("lanes"),
  },
  actions: EVERY,
  history: ({ start, actions }) => ({
    flow: start.flow,
    actions: [...start.played, ...actions],
  }),
  admissible: null,
  state: null,
});
