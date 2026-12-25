import {
  RestoreRunAggregate,
  type StartRestoreRunInput,
} from "@repo/core/modules/archive/domain/restore-run/restore-run.aggregate";
import type {
  RestoreFailure,
  RestoreFailureCause,
  RestoreKind,
  RestoreStep,
} from "@repo/core/modules/archive/domain/restore-run/restore-run.types";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { ranked } from "@repo/core/test-utils/oracle-exhaustive";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface Restoring {
  sessionId: string | null;
  restores: RestoreKind;
  base: string | null;
  at: number;
}

type Action =
  | { kind: "advance"; step: RestoreStep; at: number }
  | { kind: "putBack"; count: number | null; at: number }
  | {
      kind: "fail";
      cause: RestoreFailureCause;
      detail: string | null;
      at: number;
    }
  | ({ kind: "restart" } & Restoring)
  | { kind: "stop"; at: number };

interface History {
  start: Restoring;
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "starts-at-the-worktree-step",
    statement:
      "a restore run starts live at the worktree step, with no documents and no failure, for its task, the session to resume, its kind and base, created and last changed at its start",
    authority:
      'ADR-0091: "Four steps follow [...] `worktree` [...]", the row holds "the task, the session to resume, the step reached, the documents put back and the failure"; ADR-0092: "The `restore_run` row gains a kind [...] and the base a new branch starts from"; restore-run.repository.spec "keeps a run started at the worktree step, with or without a session"',
  },
  {
    id: "records-the-step-it-reaches",
    statement:
      "advancing a live run records the step it reached and when, and changes nothing else",
    authority:
      'ADR-0091: "The row records each step it reaches"; restore-run.repository.spec "writes the step, the documents put back and the failure over one row per task"',
  },
  {
    id: "counts-the-documents-put-back",
    statement:
      "putting documents back on a live run records their count, or none, and when, and changes nothing else",
    authority:
      'ADR-0091: "`documents` puts the kept documents back without overwriting anything and counts them"; archive GLOSSARY: "The documents step counts the distinct paths it put back or found there"; restore-run.service.spec "counts no document when there is no copy and no session"',
  },
  {
    id: "a-failure-writes-its-cause",
    statement:
      "failing a live run writes its cause and detail and when, keeps the step it failed at and the documents, and the run reads failed",
    authority:
      'ADR-0091: "A failure writes its cause on the row and leaves the task restored"; restore-run.aggregate.spec "is live until it fails"; restore-run.repository.spec "writes the step, the documents put back and the failure over one row per task"',
  },
  {
    id: "a-restart-replays-from-the-worktree",
    statement:
      "restoring a failed run again starts it over at the worktree step with no documents and no failure, for the session, kind and base asked, last changed then, as the same task's run",
    authority:
      'ADR-0091: "restoring it again replays every step from the worktree, not from the step that failed"; ADR-0092: "a run that failed is started again with the kind the user picks"; restore-run.repository.spec "starts a failed run over from the worktree step" and "writes them over on a restart"; restore-run.aggregate.spec "live again once it restarts"',
  },
  {
    id: "a-stop-is-not-resumed",
    statement:
      "at the next start, a live run stopped at worktree or documents survives failed as interrupted, with no detail, at its step and changed then; one stopped at launch or resume does not survive and is not failed; a failed run survives as it was",
    authority:
      'ADR-0091: "At the next start, a row stopped at `worktree` or `documents` fails as `interrupted` [...]; a row stopped at `launch` or `resume` is deleted"; restore-run.aggregate.spec "survives a restart at %s as failed and interrupted", "does not survive a restart at %s", "survives a restart as it was once it has failed"; restore.service.spec "keeps a failed restore as it was"',
  },
  {
    id: "lives-until-it-fails",
    statement:
      "a run reads failed exactly when it holds a failure, and live exactly when it does not",
    authority:
      'archive GLOSSARY: "A restore run lives while its restore runs, and stays while it is failed"; restore-run.aggregate.spec "is live until it fails, and live again once it restarts"',
  },
];

const LIMITS =
  "Histories follow what the restore services do: a live run advances forward, puts documents back and fails; only a failed run restarts; a run that does not survive a stop is deleted, so its history ends there. Advancing backwards, acting on a failed run, restarting a live one and failing twice are design questions the oracle leaves out. Persistence, the runner and the entity base's equals are out of reach.";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const STEPS: readonly RestoreStep[] = [
  "worktree",
  "documents",
  "launch",
  "resume",
];
const CAUSES: readonly RestoreFailureCause[] = [
  "path-occupied",
  "branch-elsewhere",
  "branch-missing",
  "branch-unavailable",
  "locked-by-other",
  "repo-missing",
  "base-missing",
  "git-missing",
  "git-too-old",
  "timed-out",
  "interrupted",
  "unknown",
];
const MAX_ACTIONS = 16;
const LATEST = 2_000_000;
const FIRST_FORGOTTEN_STEP = 2;

const instant = fc.integer({ min: 0, max: LATEST });

const restoring: fc.Arbitrary<Restoring> = fc
  .record({
    sessionId: fc.option(fc.constantFrom("session-1", "session-2")),
    restores: fc.constantFrom<RestoreKind>("task", "worktree", "new-worktree"),
    base: fc.constantFrom("main", "origin-main"),
    at: instant,
  })
  .map((input) => ({
    ...input,
    base: input.restores === "new-worktree" ? input.base : null,
  }));

const action: fc.Arbitrary<Action> = fc.oneof(
  fc.record({
    kind: fc.constant("advance" as const),
    step: fc.constantFrom(...STEPS),
    at: instant,
  }),
  fc.record({
    kind: fc.constant("putBack" as const),
    count: fc.option(fc.nat(40)),
    at: instant,
  }),
  fc.record({
    kind: fc.constant("fail" as const),
    cause: fc.constantFrom(...CAUSES),
    detail: fc.option(fc.constantFrom("/code/other", "fatal: locked")),
    at: instant,
  }),
  restoring.map((input) => ({ kind: "restart" as const, ...input })),
  fc.record({ kind: fc.constant("stop" as const), at: instant }),
);

function admissible(actions: readonly Action[]): Action[] {
  const kept: Action[] = [];
  let live = true;
  let step = 0;
  for (const next of actions) {
    if (next.kind === "advance") {
      const index = STEPS.indexOf(next.step);
      if (!live || index <= step) continue;
      step = index;
    } else if (next.kind === "putBack" || next.kind === "fail") {
      if (!live) continue;
      live = next.kind === "putBack";
    } else if (next.kind === "restart") {
      if (live) continue;
      live = true;
      step = 0;
    } else {
      kept.push(next);
      if (live && step >= FIRST_FORGOTTEN_STEP) break;
      live = false;
      continue;
    }
    kept.push(next);
  }
  return kept;
}

const histories: fc.Arbitrary<History> = fc.record({
  start: restoring,
  actions: fc
    .array(action, { maxLength: MAX_ACTIONS })
    .map((actions) => admissible(actions)),
});

interface ModelRun {
  sessionId: string | null;
  kind: RestoreKind;
  base: string | null;
  step: RestoreStep;
  documents: number | null;
  failure: RestoreFailure | null;
  createdAt: number;
  updatedAt: number;
}

interface Simulation {
  observations: Observation[];
  states: string[];
  run: ModelRun;
  isForgotten: boolean;
}

function recordOf(run: ModelRun): object {
  return {
    taskId: TASK,
    sessionId: run.sessionId,
    kind: run.kind,
    base: run.base,
    step: run.step,
    documents: run.documents,
    failure: run.failure,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
  };
}

function simulate(history: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = [];
  const observe = (checkpoint: string, value: unknown): void => {
    observations.push({ checkpoint, value });
  };
  const { start } = history;
  const run: ModelRun = {
    sessionId: start.sessionId,
    kind: start.restores,
    base: start.base,
    step: "worktree",
    documents: null,
    failure: null,
    createdAt: start.at,
    updatedAt: start.at,
  };
  const observeState = (): void => {
    observe("state", {
      hasFailed: run.failure !== null,
      isLive: run.failure === null,
    });
  };
  let restarted = false;
  let isForgotten = false;
  observe("started", recordOf(run));
  observeState();
  for (const next of history.actions) {
    if (next.kind === "advance") {
      run.step = next.step;
      run.updatedAt = next.at;
      states.push(`advanced to ${next.step}`);
      if (restarted) states.push("advanced again after a restart");
    } else if (next.kind === "putBack") {
      run.documents = next.count;
      run.updatedAt = next.at;
      states.push(
        next.count === null ? "put back no count" : "put back a count",
      );
    } else if (next.kind === "fail") {
      run.failure = { cause: next.cause, detail: next.detail };
      run.updatedAt = next.at;
      states.push(`failed at ${run.step}`);
    } else if (next.kind === "restart") {
      states.push(
        run.kind === next.restores
          ? "restarted as the same kind"
          : "restarted as another kind",
      );
      if (run.documents !== null) states.push("restarted after a count");
      run.sessionId = next.sessionId;
      run.kind = next.restores;
      run.base = next.base;
      run.step = "worktree";
      run.documents = null;
      run.failure = null;
      run.updatedAt = next.at;
      restarted = true;
    } else {
      const forgotten =
        run.failure === null && STEPS.indexOf(run.step) >= FIRST_FORGOTTEN_STEP;
      if (run.failure !== null) {
        states.push("stop kept a failed run as it was");
      } else if (forgotten) {
        states.push(`stop forgot a run at ${run.step}`);
      } else {
        run.failure = { cause: "interrupted", detail: null };
        run.updatedAt = next.at;
        states.push(`stop interrupted a run at ${run.step}`);
      }
      observe("stop", {
        survives: !forgotten,
        step: run.step,
        failure: run.failure,
      });
      if (!forgotten) observe("run-after-stop", recordOf(run));
      isForgotten = forgotten;
      observeState();
      continue;
    }
    observe(next.kind, recordOf(run));
    observeState();
  }
  return { observations, states, run, isForgotten };
}

type Start = (input: StartRestoreRunInput) => RestoreRunAggregate;

function recordOfRun(run: RestoreRunAggregate): object {
  return {
    taskId: run.taskId,
    sessionId: run.sessionId,
    kind: run.kind,
    base: run.base,
    step: run.step,
    documents: run.documents,
    failure: run.failure,
    createdAt: run.createdAt.getTime(),
    updatedAt: run.updatedAt.getTime(),
  };
}

function inputOf({ sessionId, restores, base, at }: Restoring): {
  sessionId: string | null;
  kind: RestoreKind;
  base: string | null;
  at: Date;
} {
  return { sessionId, kind: restores, base, at: new Date(at) };
}

function driverWith(start: Start): Driver<History> {
  return (history, observe) => {
    const run = start({ taskId: TASK, ...inputOf(history.start) });
    const observeState = (): void => {
      observe("state", { hasFailed: run.hasFailed(), isLive: run.isLive() });
    };
    observe("started", recordOfRun(run));
    observeState();
    for (const next of history.actions) {
      const at = new Date(next.at);
      if (next.kind === "stop") {
        const survives = run.survivesRestart(at);
        observe("stop", { survives, step: run.step, failure: run.failure });
        if (survives) observe("run-after-stop", recordOfRun(run));
        observeState();
        continue;
      }
      if (next.kind === "advance") run.advance(next.step, at);
      else if (next.kind === "putBack") run.putBack(next.count, at);
      else if (next.kind === "fail") {
        run.fail({ cause: next.cause, detail: next.detail }, at);
      } else run.restart(inputOf(next));
      observe(next.kind, recordOfRun(run));
      observeState();
    }
  };
}

class KeepsItsCountOnARestart extends RestoreRunAggregate {
  public override restart(input: {
    sessionId: string | null;
    at: Date;
    kind: RestoreKind;
    base: string | null;
  }): void {
    const { documents } = this.props;
    super.restart(input);
    this.props.documents = documents;
  }
}

class InterruptsEveryStep extends RestoreRunAggregate {
  public override survivesRestart(at: Date): boolean {
    if (!this.hasFailed()) {
      this.fail({ cause: "interrupted", detail: null }, at);
    }
    return true;
  }
}

class FailsAgainAtAStop extends RestoreRunAggregate {
  public override survivesRestart(at: Date): boolean {
    if (this.hasFailed()) {
      this.fail({ cause: "interrupted", detail: null }, at);
      return true;
    }
    return super.survivesRestart(at);
  }
}

class ForgetsItsCountOnAdvance extends RestoreRunAggregate {
  public override advance(step: RestoreStep, at: Date): void {
    super.advance(step, at);
    this.props.documents = null;
  }
}

function startAs(
  Run:
    | typeof KeepsItsCountOnARestart
    | typeof InterruptsEveryStep
    | typeof FailsAgainAtAStop
    | typeof ForgetsItsCountOnAdvance,
): Start {
  return ({ taskId, sessionId, at, kind, base }) =>
    new Run({
      id: taskId,
      props: {
        sessionId,
        kind,
        base,
        step: "worktree",
        documents: null,
        failure: null,
      },
      createdAt: at,
      updatedAt: at,
    });
}

const START: Restoring = {
  sessionId: "session-1",
  restores: "task",
  base: null,
  at: 0,
};

const ORACLE: Oracle<History> = {
  name: "restore run",
  owns: [
    "packages/core/src/modules/archive/domain/restore-run/restore-run.aggregate.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    started: "starts-at-the-worktree-step",
    advance: "records-the-step-it-reaches",
    putBack: "counts-the-documents-put-back",
    fail: "a-failure-writes-its-cause",
    restart: "a-restart-replays-from-the-worktree",
    stop: "a-stop-is-not-resumed",
    "run-after-stop": "a-stop-is-not-resumed",
    state: "lives-until-it-fails",
  },
  histories,
  constructed: {
    "a stop at the documents, then a restore again as a new worktree": {
      start: START,
      actions: [
        { kind: "advance", step: "documents", at: 10 },
        { kind: "putBack", count: 3, at: 20 },
        { kind: "stop", at: 30 },
        { kind: "stop", at: 40 },
        {
          kind: "restart",
          sessionId: null,
          restores: "new-worktree",
          base: "main",
          at: 50,
        },
        { kind: "advance", step: "documents", at: 60 },
      ],
    },
    "a restore played to its last step, then stopped": {
      start: START,
      actions: [
        { kind: "advance", step: "documents", at: 10 },
        { kind: "putBack", count: null, at: 20 },
        { kind: "advance", step: "launch", at: 30 },
        { kind: "advance", step: "resume", at: 40 },
        { kind: "stop", at: 50 },
      ],
    },
    "a failure at launch kept through a stop": {
      start: { ...START, restores: "worktree" },
      actions: [
        { kind: "advance", step: "documents", at: 10 },
        { kind: "putBack", count: 2, at: 20 },
        { kind: "advance", step: "launch", at: 30 },
        { kind: "fail", cause: "timed-out", detail: "launch", at: 40 },
        { kind: "stop", at: 50 },
        {
          kind: "restart",
          sessionId: "session-2",
          restores: "worktree",
          base: null,
          at: 60,
        },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((input) => RestoreRunAggregate.start(input)),
  reach: {
    states: [
      ...STEPS.slice(1).map((step) => `advanced to ${step}`),
      "put back a count",
      "put back no count",
      ...STEPS.map((step) => `failed at ${step}`),
      "restarted as the same kind",
      "restarted as another kind",
      "restarted after a count",
      "advanced again after a restart",
      "stop kept a failed run as it was",
      ...STEPS.slice(0, FIRST_FORGOTTEN_STEP).map(
        (step) => `stop interrupted a run at ${step}`,
      ),
      ...STEPS.slice(FIRST_FORGOTTEN_STEP).map(
        (step) => `stop forgot a run at ${step}`,
      ),
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a restart that keeps the count",
      laws: ["a-restart-replays-from-the-worktree"],
      driver: driverWith(startAs(KeepsItsCountOnARestart)),
    },
    {
      name: "a stop that interrupts every step",
      laws: ["a-stop-is-not-resumed"],
      driver: driverWith(startAs(InterruptsEveryStep)),
    },
    {
      name: "a stop that fails a failed run again",
      laws: ["a-stop-is-not-resumed"],
      driver: driverWith(startAs(FailsAgainAtAStop)),
    },
    {
      name: "an advance that forgets the count",
      laws: ["records-the-step-it-reaches"],
      driver: driverWith(startAs(ForgetsItsCountOnAdvance)),
    },
  ],
};

oracleSuite(ORACLE);

type Untimed<A> = A extends { at: number } ? Omit<A, "at"> : never;

const FIRST_INSTANT = 1_000_000;

const BY_KIND: Record<RestoreKind, Untimed<Restoring>> = {
  task: { sessionId: "session-1", restores: "task", base: null },
  worktree: { sessionId: null, restores: "worktree", base: null },
  "new-worktree": {
    sessionId: "session-2",
    restores: "new-worktree",
    base: "main",
  },
};

function lastRead(trace: readonly Observation[]): unknown {
  return trace.findLast(({ checkpoint }) => checkpoint !== "state")?.value;
}

exhaustiveSuite<History, Untimed<Restoring>, Untimed<Action>>(ORACLE, {
  starts: BY_KIND,
  actions: {
    "advance to documents": { kind: "advance", step: "documents" },
    "advance to launch": { kind: "advance", step: "launch" },
    "advance to resume": { kind: "advance", step: "resume" },
    "put back no count": { kind: "putBack", count: null },
    "put back 0": { kind: "putBack", count: 0 },
    "put back 3": { kind: "putBack", count: 3 },
    "fail with a detail": {
      kind: "fail",
      cause: "path-occupied",
      detail: "/code/other",
    },
    "fail with an empty detail": { kind: "fail", cause: "unknown", detail: "" },
    "fail as interrupted": {
      kind: "fail",
      cause: "interrupted",
      detail: null,
    },
    "restart the task": { kind: "restart", ...BY_KIND.task },
    "restart the worktree": { kind: "restart", ...BY_KIND.worktree },
    "restart as a new worktree": {
      kind: "restart",
      ...BY_KIND["new-worktree"],
    },
    stop: { kind: "stop" },
  },
  history: ({ start, actions }) => ({
    start: { ...start, at: FIRST_INSTANT },
    actions: actions.map((untimed, index) => ({
      ...untimed,
      at: FIRST_INSTANT + index + 1,
    })),
  }),
  admissible: ({ actions }) => {
    const timed = actions.map((untimed) => ({ ...untimed, at: 0 }));
    return admissible(timed).length === actions.length;
  },
  state: {
    model: (history) => {
      const { run, isForgotten } = simulate(history);
      return ranked({ run, isForgotten }, (value) => value >= FIRST_INSTANT);
    },
    observed: (trace) =>
      ranked(lastRead(trace), (value) => value >= FIRST_INSTANT),
  },
});
