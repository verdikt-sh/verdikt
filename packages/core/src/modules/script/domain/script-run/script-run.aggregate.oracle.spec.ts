import {
  type FailScriptRunInput,
  isScriptFailure,
  type ScriptLog,
  ScriptRunAggregate,
  type ScriptRunStatus,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import {
  SCRIPT_NAMES,
  type ScriptName,
} from "@repo/core/modules/script/domain/script-run/script-run.types";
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

type Failing = Required<Omit<FailScriptRunInput, "at">>;

type Untimed =
  | { kind: "wait" | "decline" | "miss" }
  | { kind: "start"; fingerprint: string }
  | { kind: "pass"; line: string }
  | { kind: "fail"; how: Failing };

type Action = Untimed & { at: number };

interface History {
  script: ScriptName;
  at: number;
  actions: Action[];
}

const FAILURES: Failing["failure"][] = [
  "exit",
  "signal",
  "spawn",
  "prepare",
  "unreadable",
  "interrupted",
  "stopped",
];
const LATEST = 2_000_000;
const MAX_ACTIONS = 10;

const LAWS: Law[] = [
  {
    id: "opens-waiting",
    statement:
      "a run opens waiting for the user's trust, one for each script of a task, with nothing of a run",
    authority:
      'script GLOSSARY "Script run": "Where one script of one task stands"; script-run.aggregate.spec "opens waiting, with nothing of a run yet"',
  },
  {
    id: "keeps-nothing-of-the-run-before",
    statement:
      "a run that waits, is declined, is absent, starts again or fails before it started keeps nothing of the run before",
    authority:
      'script-run.aggregate.spec "keeps nothing of the run before once %s" and "fails before it started with nothing of the run before it"',
  },
  {
    id: "knows-the-bytes-it-runs",
    statement:
      "a run that started keeps when it did and the fingerprint of its bytes until it ends and after",
    authority:
      'ADR-0044, a run executes the approved bytes; script-run.aggregate.spec "keeps when it started, on which bytes, and how it failed"',
  },
  {
    id: "ends-with-how-it-ended",
    statement:
      "a run that passed ended with code 0 and no failure, and one that failed with its reason, code, signal and PATH seen, each with its log and its end",
    authority:
      'script GLOSSARY "Script failure", "PATH seen" and "Log"; script-run.aggregate.spec "passes with nothing of the failure before it"',
  },
  {
    id: "closed-set-of-failures",
    statement:
      "every reason of the closed set reads as a script failure, and no other text",
    authority:
      'script GLOSSARY "Script failure": "Why a script run failed, as one of a closed set of reasons"',
  },
];

interface Run {
  fingerprint: string | null;
  startedAt: number | null;
}

interface End extends Omit<Failing, "failure"> {
  failure: Failing["failure"] | null;
  endedAt: number | null;
}

interface Model {
  status: ScriptRunStatus;
  run: Run;
  end: End;
  updatedAt: number;
}

const NO_RUN: Run = { fingerprint: null, startedAt: null };
const NO_END: End = {
  failure: null,
  exitCode: null,
  signal: null,
  pathSeen: null,
  log: null,
  endedAt: null,
};

const STATUS_AFTER = {
  wait: "waiting",
  decline: "declined",
  miss: "absent",
} as const;

function logOf(text: string): ScriptLog {
  return { lines: [{ n: 0, stream: "out", text }], dropped: 0 };
}

function isPossible(status: ScriptRunStatus, { kind }: Untimed): boolean {
  if (kind === "fail") return true;
  return (kind === "pass") === (status === "running");
}

function nextOf(model: Model, action: Action): Model {
  const updatedAt = action.at;
  if (action.kind === "start") {
    const { fingerprint, at } = action;
    const run = { fingerprint, startedAt: at };
    return { status: "running", run, end: NO_END, updatedAt };
  }
  if (action.kind === "pass") {
    const log = logOf(action.line);
    const end = { ...NO_END, exitCode: 0, log, endedAt: action.at };
    return { status: "passed", run: model.run, end, updatedAt };
  }
  if (action.kind === "fail") {
    const run = model.status === "running" ? model.run : NO_RUN;
    const end = { ...action.how, endedAt: action.at };
    return { status: "failed", run, end, updatedAt };
  }
  const status = STATUS_AFTER[action.kind];
  return { status, run: NO_RUN, end: NO_END, updatedAt };
}

function opening(at: number): Model {
  return { status: "waiting", run: NO_RUN, end: NO_END, updatedAt: at };
}

function possible(actions: readonly Action[]): Action[] {
  let model = opening(0);
  return actions.filter((action) => {
    const isKept = isPossible(model.status, action);
    if (isKept) model = nextOf(model, action);
    return isKept;
  });
}

function observationsOf(kind: string, model: Model): Observation[] {
  return [
    {
      checkpoint: `${kind}: state`,
      value: { status: model.status, updatedAt: model.updatedAt },
    },
    { checkpoint: `${kind}: run`, value: model.run },
    { checkpoint: `${kind}: end`, value: model.end },
  ];
}

function simulate({ script, at, actions }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  let model = opening(at);
  const states: string[] = [];
  const observations: Observation[] = [
    {
      checkpoint: "opened",
      value: { id: `task-1:${script}`, taskId: "task-1", script },
    },
    ...observationsOf("open", model),
  ];
  for (const action of actions) {
    states.push(`${action.kind} while ${model.status}`);
    model = nextOf(model, action);
    observations.push(...observationsOf(action.kind, model));
    if (action.kind === "fail") {
      observations.push({
        checkpoint: "known failure",
        value: [true, false],
      });
    }
  }
  return { observations, states, model };
}

type Open = (input: { script: ScriptName; at: Date }) => ScriptRunAggregate;

function play(run: ScriptRunAggregate, action: Action): void {
  const at = new Date(action.at);
  switch (action.kind) {
    case "wait":
      run.wait(at);
      return;
    case "decline":
      run.decline(at);
      return;
    case "miss":
      run.miss(at);
      return;
    case "start":
      run.start({ fingerprint: action.fingerprint, at });
      return;
    case "pass":
      run.pass({ log: logOf(action.line), at });
      return;
    case "fail":
      run.fail({ ...action.how, at });
      return;
  }
}

function driverWith(open: Open): Driver<History> {
  return ({ script, at, actions }, observe) => {
    const run = open({ script, at: new Date(at) });
    const observeRun = (kind: string): void => {
      observe(`${kind}: state`, {
        status: run.status,
        updatedAt: run.updatedAt.getTime(),
      });
      observe(`${kind}: run`, {
        fingerprint: run.fingerprint,
        startedAt: run.startedAt?.getTime() ?? null,
      });
      observe(`${kind}: end`, {
        failure: run.failure,
        exitCode: run.exitCode,
        signal: run.signal,
        pathSeen: run.pathSeen,
        log: run.log,
        endedAt: run.endedAt?.getTime() ?? null,
      });
    };
    observe("opened", { id: run.id, taskId: run.taskId, script: run.script });
    observeRun("open");
    for (const action of actions) {
      play(run, action);
      observeRun(action.kind);
      if (action.kind === "fail") {
        observe("known failure", [
          isScriptFailure(action.how.failure),
          isScriptFailure(`${action.how.failure}!`),
        ]);
      }
    }
  };
}

class ForgetsItsBytes extends ScriptRunAggregate {
  public override fail(input: FailScriptRunInput): void {
    super.fail(input);
    this.props.fingerprint = null;
    this.props.startedAt = null;
  }
}

class KeepsTheOldFailure extends ScriptRunAggregate {
  public override wait(at: Date): void {
    const { failure } = this.props;
    super.wait(at);
    this.props.failure = failure;
  }
}

function openAs(Run: typeof ForgetsItsBytes | typeof KeepsTheOldFailure): Open {
  return ({ script, at }) =>
    new Run({
      id: `task-1:${script}`,
      props: {
        taskId: "task-1",
        script,
        status: "waiting",
        ...NO_RUN,
        ...NO_END,
        startedAt: null,
        endedAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
}

const COMMAND_NOT_FOUND: Failing = {
  failure: "exit",
  exitCode: 127,
  signal: null,
  pathSeen: "/usr/bin:/bin",
  log: logOf("pnpm: command not found"),
};
const STOPPED: Failing = {
  failure: "stopped",
  exitCode: null,
  signal: "SIGTERM",
  pathSeen: null,
  log: logOf("installing"),
};
const NOT_PREPARED: Failing = {
  failure: "prepare",
  exitCode: null,
  signal: null,
  pathSeen: null,
  log: null,
};

const failing: fc.Arbitrary<Failing> = fc.oneof(
  fc.constantFrom(COMMAND_NOT_FOUND, STOPPED, NOT_PREPARED),
  fc.record({
    failure: fc.constantFrom(...FAILURES),
    exitCode: fc.option(fc.nat(255)),
    signal: fc.option(fc.constantFrom("SIGTERM", "SIGKILL")),
    pathSeen: fc.option(fc.constant("/bin")),
    log: fc.option(fc.constantFrom(logOf("done"), logOf(""))),
  }),
);

const untimed: fc.Arbitrary<Untimed> = fc.oneof(
  fc.record({
    kind: fc.constantFrom("wait" as const, "decline" as const, "miss" as const),
  }),
  fc.record({
    kind: fc.constant("start" as const),
    fingerprint: fc.constantFrom("bytes-1", "bytes-2"),
  }),
  fc.record({
    kind: fc.constant("pass" as const),
    line: fc.constantFrom("done", "installed"),
  }),
  fc.record({ kind: fc.constant("fail" as const), how: failing }),
);

const timed: fc.Arbitrary<Action> = fc
  .tuple(untimed, fc.nat(LATEST))
  .map(([action, at]) => ({ ...action, at }));

function historyOf(actions: readonly Untimed[]): History {
  return {
    script: "launch",
    at: 1,
    actions: actions.map((action, index) => ({ ...action, at: index + 2 })),
  };
}

const LAW_OF_PART = {
  open: "opens-waiting",
  wait: "keeps-nothing-of-the-run-before",
  decline: "keeps-nothing-of-the-run-before",
  miss: "keeps-nothing-of-the-run-before",
};

const STATUSES = [
  "waiting",
  "declined",
  "running",
  "passed",
  "failed",
  "absent",
];

const ORACLE: Oracle<History> = {
  name: "script run",
  owns: [
    "packages/core/src/modules/script/domain/script-run/script-run.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "A run passes only while it runs, and waits, is declined, is absent or starts only while it does not, as the script service calls it; the service's own oracle covers the queue and the trust.",
  checkpoints: {
    opened: "opens-waiting",
    ...Object.fromEntries(
      Object.entries(LAW_OF_PART).map(([kind, law]) => [`${kind}: *`, law]),
    ),
    "start: state": "knows-the-bytes-it-runs",
    "start: run": "knows-the-bytes-it-runs",
    "start: end": "keeps-nothing-of-the-run-before",
    "pass: state": "ends-with-how-it-ended",
    "pass: run": "knows-the-bytes-it-runs",
    "pass: end": "ends-with-how-it-ended",
    "fail: state": "ends-with-how-it-ended",
    "fail: run": "knows-the-bytes-it-runs",
    "fail: end": "ends-with-how-it-ended",
    "known failure": "closed-set-of-failures",
  },
  histories: fc.record({
    script: fc.constantFrom(...SCRIPT_NAMES),
    at: fc.nat(LATEST),
    actions: fc
      .array(timed, { maxLength: MAX_ACTIONS })
      .map((actions) => possible(actions)),
  }),
  constructed: {
    "a launch that lacks a command, then passes once it is installed":
      historyOf([
        { kind: "start", fingerprint: "bytes-1" },
        { kind: "fail", how: COMMAND_NOT_FOUND },
        { kind: "start", fingerprint: "bytes-2" },
        { kind: "pass", line: "done" },
      ]),
    "a script changed after a failure, then waiting for trust, then gone":
      historyOf([
        { kind: "start", fingerprint: "bytes-1" },
        { kind: "fail", how: STOPPED },
        { kind: "wait" },
        { kind: "decline" },
        { kind: "miss" },
        { kind: "fail", how: NOT_PREPARED },
      ]),
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(({ script, at }) =>
    ScriptRunAggregate.open({ taskId: "task-1", script, at }),
  ),
  reach: {
    states: [
      ...["wait", "decline", "miss", "start"].flatMap((kind) =>
        STATUSES.filter((status) => status !== "running").map(
          (status) => `${kind} while ${status}`,
        ),
      ),
      "pass while running",
      ...STATUSES.map((status) => `fail while ${status}`),
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a failed run that forgets which bytes it ran",
      laws: ["knows-the-bytes-it-runs"],
      driver: driverWith(openAs(ForgetsItsBytes)),
    },
    {
      name: "a run that waits with the failure of the one before",
      laws: ["keeps-nothing-of-the-run-before"],
      driver: driverWith(openAs(KeepsTheOldFailure)),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, ScriptName, Untimed>(ORACLE, {
  starts: { launch: "launch", teardown: "teardown" },
  actions: {
    wait: { kind: "wait" },
    decline: { kind: "decline" },
    miss: { kind: "miss" },
    "start on some bytes": { kind: "start", fingerprint: "bytes-1" },
    "start on other bytes": { kind: "start", fingerprint: "bytes-2" },
    pass: { kind: "pass", line: "done" },
    "fail on a missing command": { kind: "fail", how: COMMAND_NOT_FOUND },
    "fail as stopped": { kind: "fail", how: STOPPED },
    "fail before it starts": { kind: "fail", how: NOT_PREPARED },
  },
  history: ({ start, actions }) => ({
    script: start,
    at: FIRST_INSTANT,
    actions: actions.map((action, index) => ({
      ...action,
      at: FIRST_INSTANT + index + 1,
    })),
  }),
  admissible: ({ actions }) =>
    possible(actions.map((action) => ({ ...action, at: 0 }))).length ===
    actions.length,
  state: {
    model: (history) =>
      ranked([history.script, simulate(history).model], isInstant),
    observed: (trace) =>
      ranked(
        trace
          .filter(({ checkpoint }) => checkpoint !== "known failure")
          .slice(-3)
          .map(({ value }) => value),
        isInstant,
      ),
  },
});
