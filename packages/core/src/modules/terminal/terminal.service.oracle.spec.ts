import { MessageChannel } from "node:worker_threads";

import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  type SessionExit,
  SessionService,
  type SessionStatus,
} from "@repo/core/modules/session/session.service";
import {
  databaseResetOf,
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
  scriptTaskId,
  settledScript,
} from "@repo/core/test-utils/script-testing";
import {
  bootTaskTerminals,
  callsMeanwhile,
  hookReceiverOf,
  hookTokenOf,
  inSessionQueue,
  keptSessionOf,
  type Meanwhile,
  type StartMoment,
  TERMINAL_SIZE,
  type TaskTerminalBed,
} from "@repo/core/test-utils/terminal-testing";
import * as fc from "fast-check";
import { afterAll, vi } from "vitest";

const REPORTS = [
  "UserPromptSubmit",
  "PreToolUse",
  "PermissionRequest",
  "Stop",
  "StopFailure",
  "SessionEnd",
] as const;

type Report = (typeof REPORTS)[number];
type Leave = "turnOff" | "archive";
type Moment = "before" | StartMoment;

type Action =
  | { kind: "open" }
  | { kind: "openFails" }
  | { kind: "openTwice" }
  | { kind: "openLeaving"; leave: Leave; at: Moment }
  | { kind: "exit"; code: number }
  | { kind: "closeTerminal" }
  | { kind: "turnOff"; late: boolean }
  | { kind: "lateEnd" }
  | { kind: "turnOn" }
  | { kind: "archive" }
  | { kind: "restore" }
  | { kind: "report"; event: Report }
  | { kind: "view"; shown: boolean };

interface History {
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "one-claude-per-session",
    statement:
      "a session that is on starts one claude, imposing its conversation until a start went through and resuming it after; one that is off, archived or whose claude runs is refused, also when two calls come at once; a turn off or an archive that lands before the start has it refused, one that comes during it waits and hangs its claude up, and no claude runs after either",
    authority:
      'ADR-0052: "The host refuses a session that is off and one whose claude still runs", "two opens at once start one claude, and a turn off that comes meanwhile waits for it and hangs it up", "once a start went through, every later one passes --resume"; session GLOSSARY "Archived"',
  },
  {
    id: "a-failed-start-leaves-the-session-as-it-was",
    statement:
      "a start whose program cannot be spawned leaves the session on, not started, with no claude and no token",
    authority:
      'open-terminal and session specs: "opens a terminal again after its first opening failed", "forgets the token of a start that failed"',
  },
  {
    id: "the-end-of-its-claude-turns-a-session-off",
    statement:
      "when the claude of a session ends the session turns off and its token is forgotten; it reads failed only for an end nobody asked for and it did not announce, and never stays working or needing input",
    authority:
      'ADR-0052: "When the program ends, the session turns off, unless a turn off ended it"; ADR-0053: "The token is forgotten when the process ends"; ADR-0054: "A process that ends never leaves a session working"',
  },
  {
    id: "a-late-end-touches-no-newer-claude",
    statement:
      "the end of a claude a turn off hung up changes neither the state of a session turned on since, nor the status or the token of the claude started since",
    authority:
      'ADR-0052: "a session resumed while its old claude was still dying stays on"; ADR-0053: "Each start gets a token of its own"',
  },
  {
    id: "archived-stays-off",
    statement:
      "archiving turns the session off and ends its claude, no turn on wakes it, and a restore leaves it off",
    authority: 'session GLOSSARY "Archived"; ADR-0089',
  },
  {
    id: "the-status-follows-the-reports",
    statement:
      "a report of the running claude moves the status as the status rule says, seen or unseen, and showing an unread session reads it",
    authority: 'ADR-0054: "One pure rule turns a status and an event"',
  },
  {
    id: "every-report-and-every-end-is-kept",
    statement:
      "the session events are each report the session heard and each end of a claude, in order, with the status they led to",
    authority: "ADR-0055, first paragraph and first decision",
  },
];

const LIMITS =
  "A claude hung up late ends before the next one of the same session does: past that, an end does not say which start it closes. Launch scripts, locked folders, conversations and the restart of the host have specs of their own.";

const TASK = scriptTaskId(1);
const RUNS = 40;
const MAX_ACTIONS = 12;
const TICK_MS = 1000;
const FIRST_PTY_PID = 8000;
const HUNG_UP: SessionExit = { code: null, signal: "SIGHUP", error: null };

const histories: fc.Arbitrary<History> = fc.record({
  actions: fc.array(
    fc.oneof(
      { weight: 5, arbitrary: fc.constant<Action>({ kind: "open" }) },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "openFails" }) },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("openLeaving" as const),
          leave: fc.constantFrom<Leave>("turnOff", "archive"),
          at: fc.constantFrom<Moment>("before", "waiting", "spawning"),
        }),
      },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "openTwice" }) },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("exit" as const),
          code: fc.constantFrom(0, 1),
        }),
      },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "closeTerminal" }) },
      {
        weight: 3,
        arbitrary: fc.record({
          kind: fc.constant("turnOff" as const),
          late: fc.boolean(),
        }),
      },
      { weight: 2, arbitrary: fc.constant<Action>({ kind: "lateEnd" }) },
      { weight: 5, arbitrary: fc.constant<Action>({ kind: "turnOn" }) },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "archive" }) },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "restore" }) },
      {
        weight: 5,
        arbitrary: fc.record({
          kind: fc.constant("report" as const),
          event: fc.constantFrom(...REPORTS),
        }),
      },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant("view" as const),
          shown: fc.boolean(),
        }),
      },
    ),
    { maxLength: MAX_ACTIONS },
  ),
});

const ENDINGS: ReadonlySet<Action["kind"]> = new Set([
  "exit",
  "closeTerminal",
  "turnOff",
  "archive",
]);

function endsAClaude(action: Action, live: boolean): boolean {
  return (
    action.kind === "openTwice" ||
    action.kind === "openLeaving" ||
    (live && ENDINGS.has(action.kind))
  );
}

interface Model {
  on: boolean;
  archived: boolean;
  started: boolean;
  live: boolean;
  dying: boolean;
  hears: boolean;
  viewed: boolean;
  announced: boolean;
  status: SessionStatus;
  events: [string, SessionStatus][];
  states: string[];
  observe: Observe;
}

function isBusy(status: SessionStatus): boolean {
  return status === "working" || status === "needs-input";
}

function atRest(model: Model): void {
  if (isBusy(model.status)) model.status = "idle";
}

function modelOpens(model: Model): string {
  if (!model.on || model.archived) {
    model.states.push("refused: off");
    return "SESSION.OFF";
  }
  if (model.live) {
    model.states.push("refused: already running");
    return "SESSION.ALREADY_RUNNING";
  }
  if (model.dying) model.states.push("started while the one before was dying");
  const outcome = model.started ? "--resume" : "--session-id";
  model.states.push(model.started ? "resumed" : "started");
  model.started = true;
  model.live = true;
  model.hears = true;
  model.announced = false;
  if (model.status !== "unread") model.status = "idle";
  return outcome;
}

function modelEnds(
  model: Model,
  { failed, turnedOff }: { failed: boolean; turnedOff: boolean },
): void {
  model.live = false;
  model.hears = false;
  if (failed && !turnedOff && !model.announced) {
    model.status = "failed";
    model.states.push("failed by its end");
  } else {
    atRest(model);
  }
  if (!turnedOff) model.on = false;
  model.events.push(["ProcessExit", model.status]);
}

function modelTurnsOff(model: Model, late: boolean): void {
  model.on = false;
  if (!model.live) return;
  if (late) {
    model.live = false;
    model.dying = true;
    model.states.push("hung up, its end late");
    return;
  }
  modelEnds(model, { failed: true, turnedOff: true });
}

function modelLateEnd(model: Model): void {
  if (!model.dying) return;
  model.dying = false;
  if (model.live) {
    model.states.push("late end beside a newer claude");
    model.events.push(["ProcessExit", model.status]);
    return;
  }
  if (model.on) model.states.push("late end after a turn on");
  modelEnds(model, { failed: true, turnedOff: true });
}

function modelArchives(model: Model): void {
  model.archived = true;
  model.states.push(model.live ? "archived while running" : "archived");
  modelTurnsOff(model, false);
}

const REPORTED: Record<Report, (model: Model) => SessionStatus> = {
  UserPromptSubmit: () => "working",
  PreToolUse: () => "working",
  PermissionRequest: () => "needs-input",
  Stop: ({ viewed }) => (viewed ? "idle" : "unread"),
  StopFailure: () => "failed",
  SessionEnd: ({ status }) => (isBusy(status) ? "idle" : status),
};

const MODEL: Handlers<Action, Model, void> = {
  open: (model) => {
    model.observe("opened", modelOpens(model));
  },
  openFails: (model) => {
    const refusal =
      !model.on || model.archived
        ? "SESSION.OFF"
        : model.live
          ? "SESSION.ALREADY_RUNNING"
          : null;
    if (refusal === null) {
      model.hears = false;
      model.states.push("failed to start");
    }
    model.observe("open-failed", refusal ?? "not spawned");
  },
  openTwice: (model) => {
    model.states.push("opened twice at once");
    model.observe("opened", [modelOpens(model), modelOpens(model)]);
  },
  openLeaving: (model, { leave, at }) => {
    model.states.push(`${leave} at an open, ${at}`);
    const modelLeaves = (): void => {
      if (leave === "archive") modelArchives(model);
      else modelTurnsOff(model, false);
    };
    if (at !== "spawning") modelLeaves();
    const outcome = modelOpens(model);
    if (at === "spawning") modelLeaves();
    model.observe("opened", { outcome, leftRunning: false });
  },
  exit: (model, { code }) => {
    if (model.live) modelEnds(model, { failed: code !== 0, turnedOff: false });
  },
  closeTerminal: (model) => {
    if (model.live) modelEnds(model, { failed: false, turnedOff: false });
  },
  turnOff: (model, { late }) => {
    modelTurnsOff(model, late);
  },
  lateEnd: modelLateEnd,
  turnOn: (model) => {
    if (model.archived) model.states.push("turn on refused by the archive");
    else model.on = true;
  },
  archive: modelArchives,
  restore: (model) => {
    if (model.archived) model.states.push("restored");
    model.archived = false;
  },
  report: (model, { event }) => {
    if (!model.hears) {
      model.states.push("report with a forgotten token");
      return;
    }
    if (event === "UserPromptSubmit") model.announced = false;
    if (event === "SessionEnd") model.announced = true;
    model.status = REPORTED[event](model);
    model.events.push([event, model.status]);
  },
  view: (model, { shown }) => {
    model.viewed = shown;
    if (shown && model.status === "unread") model.status = "idle";
  },
};

function simulate({ actions }: History): {
  observations: Observation[];
  states: string[];
} {
  const observations: Observation[] = [];
  const model: Model = {
    on: true,
    archived: false,
    started: false,
    live: false,
    dying: false,
    hears: false,
    viewed: false,
    announced: false,
    status: "idle",
    events: [],
    states: ["created"],
    observe: (checkpoint, value) => {
      observations.push({ checkpoint, value });
    },
  };
  const record = (kind: Action["kind"]): void => {
    model.observe(`after-${kind}`, {
      state: model.on ? "on" : "off",
      archived: model.archived,
      status: model.status,
      live: model.live,
      heard: model.hears ? 1 : 0,
    });
  };
  for (const action of actions) {
    if (model.dying && endsAClaude(action, model.live)) {
      modelLateEnd(model);
      record("lateEnd");
    }
    dispatch(MODEL, { subject: model, action });
    record(action.kind);
  }
  model.observe("events", model.events);
  return { observations, states: model.states };
}

interface Running {
  terminalId: string;
  page: MessageChannel["port1"];
  pty: TaskTerminalBed["ptys"]["spawned"][number];
}

interface Lab {
  bed: TaskTerminalBed;
  sessions: SessionService;
  ends: (() => void)[];
  meanwhile: Meanwhile;
  reset: () => Promise<void>;
}

interface Subject {
  lab: Lab;
  sessionId: string;
  live: Running | null;
  dying: Running | null;
  tokens: string[];
  observe: Observe;
}

async function bootLab(): Promise<Lab> {
  const bed = await bootTaskTerminals();
  await bed.createTask({ index: 1, title: "Fix the login" });
  await settledScript(bed.module, {
    taskId: TASK,
    script: "launch",
    statuses: ["absent"],
  });
  const sessions = bed.module.get(SessionService);
  const ends: (() => void)[] = [];
  const ended = sessions.ended.bind(sessions);
  vi.spyOn(sessions, "ended").mockImplementation(async (sessionId, exit) => {
    try {
      await ended(sessionId, exit);
    } finally {
      ends.shift()?.();
    }
  });
  return {
    bed,
    sessions,
    ends,
    meanwhile: callsMeanwhile(bed),
    reset: await resetWhenExhaustive(() => databaseResetOf(bed.module)),
  };
}

let booting: Promise<Lab> | null = null;
let opened = 0;
let sessionCount = 0;

afterAll(async () => {
  const lab = await booting;
  await lab?.bed.terminals.closeAll();
  await lab?.bed.module.close();
});

function startedAs(
  subject: Subject,
  { running, token }: { running: Running; token: string },
): void {
  subject.live = running;
  subject.tokens.push(token);
}

async function opens(subject: Subject): Promise<string> {
  const { bed } = subject.lab;
  opened += 1;
  const terminalId = `terminal-${String(opened)}`;
  const { port1: page, port2 } = new MessageChannel();
  bed.terminals.offerTerminalPort(terminalId, port2);
  const before = bed.ptys.spawned.length;
  const pid = FIRST_PTY_PID + before;
  bed.processes.remove(pid);
  bed.processes.addRow({ pid });
  try {
    await bed.terminals.open({
      terminalId,
      program: "claude",
      taskId: null,
      sessionId: subject.sessionId,
      cwd: null,
      ...TERMINAL_SIZE,
    });
  } catch (error) {
    page.close();
    return error instanceof ExceptionBase ? error.code : "not spawned";
  }
  const pty = bed.ptys.spawned[before];
  if (pty === undefined) throw new Error("no claude was spawned");
  startedAs(subject, {
    running: { terminalId, page, pty },
    token: hookTokenOf(bed, before),
  });
  return pty.input.args[0] ?? "";
}

async function endOf(
  { lab }: Subject,
  { running, exit }: { running: Running; exit: SessionExit },
): Promise<void> {
  const heard = new Promise<void>((resolve) => {
    lab.ends.push(resolve);
  });
  lab.bed.processes.remove(running.pty.pid);
  running.pty.exit(exit);
  await heard;
  running.page.close();
}

async function hungUp(subject: Subject): Promise<void> {
  const running = subject.live;
  subject.live = null;
  if (running !== null) await endOf(subject, { running, exit: HUNG_UP });
}

async function lateEnd(subject: Subject): Promise<void> {
  const running = subject.dying;
  subject.dying = null;
  if (running !== null) await endOf(subject, { running, exit: HUNG_UP });
}

function leaves({ lab, sessionId }: Subject, leave: Leave): Promise<unknown> {
  return leave === "archive"
    ? lab.sessions.archive(sessionId)
    : lab.sessions.turn(sessionId, "off");
}

async function opensLeaving(
  subject: Subject,
  { at, call }: { at: Moment; call: () => Promise<unknown> },
): Promise<string> {
  const { meanwhile } = subject.lab;
  const left: Promise<unknown>[] = [];
  meanwhile.call = () => {
    left.push(call());
  };
  if (at === "before") meanwhile.call();
  else meanwhile.at = at;
  const outcome = await opens(subject);
  if (meanwhile.at !== null) {
    meanwhile.at = null;
    meanwhile.call();
  }
  await Promise.all(left);
  return outcome;
}

function leftRunning({ lab, live }: Subject): boolean {
  return (
    live !== null &&
    lab.bed.processes.rows.some(({ pid }) => pid === live.pty.pid)
  );
}

const DRIVER: Handlers<Action, Subject, Promise<void>> = {
  open: async (subject) => {
    subject.observe("opened", await opens(subject));
  },
  openFails: async (subject) => {
    const { ptys } = subject.lab.bed;
    ptys.spawnFailure = "posix_spawnp failed";
    const outcome = await opens(subject);
    ptys.spawnFailure = null;
    subject.observe("open-failed", outcome);
  },
  openTwice: async (subject) => {
    subject.observe(
      "opened",
      await Promise.all([opens(subject), opens(subject)]),
    );
  },
  openLeaving: async (subject, { leave, at }) => {
    const outcome = await opensLeaving(subject, {
      at,
      call: () => leaves(subject, leave),
    });
    subject.observe("opened", { outcome, leftRunning: leftRunning(subject) });
    await hungUp(subject);
  },
  exit: async (subject, { code }) => {
    const running = subject.live;
    subject.live = null;
    if (running === null) return;
    await endOf(subject, {
      running,
      exit: { code, signal: null, error: null },
    });
  },
  closeTerminal: async (subject) => {
    const running = subject.live;
    if (running === null) return;
    const { bed } = subject.lab;
    await bed.terminals.close({ terminalId: running.terminalId });
    await hungUp(subject);
  },
  turnOff: async (subject, { late }) => {
    await subject.lab.sessions.turn(subject.sessionId, "off");
    if (!late) {
      await hungUp(subject);
    } else if (subject.live !== null) {
      subject.dying = subject.live;
      subject.live = null;
    }
  },
  lateEnd,
  turnOn: async ({ lab, sessionId }) => {
    await lab.sessions.turn(sessionId, "on");
  },
  archive: async (subject) => {
    await subject.lab.sessions.archive(subject.sessionId);
    await hungUp(subject);
  },
  restore: async ({ lab, sessionId }) => {
    await lab.sessions.restore({ taskId: TASK, sessionId });
  },
  report: async ({ lab, sessionId, tokens }, { event }) => {
    hookReceiverOf(lab.bed).deliver({
      token: tokens.at(-1) ?? "",
      event,
      body: {},
    });
    await inSessionQueue(lab.bed, {
      sessionId,
      work: () => Promise.resolve(),
    });
  },
  view: async ({ lab, sessionId }, { shown }) => {
    await lab.sessions.view(shown ? sessionId : null);
  },
};

async function observeSession(
  { lab, sessionId, tokens, observe }: Subject,
  kind: Action["kind"],
): Promise<void> {
  const admitted = hookReceiverOf(lab.bed).admitted();
  observe(`after-${kind}`, {
    ...(await keptSessionOf(lab.bed, sessionId)),
    live: lab.bed.module
      .get(ProcessService)
      .isOwnerLive({ kind: "session", id: sessionId }),
    heard: tokens.filter((token) => admitted.includes(token)).length,
  });
}

function driverWith(
  handlers: Partial<Handlers<Action, Subject, Promise<void>>>,
): Driver<History> {
  const played = { ...DRIVER, ...handlers };
  return async ({ actions }, observe) => {
    booting ??= bootLab();
    const lab = await booting;
    sessionCount += 1;
    const sessionId = `0190a3c2-7b1e-7c00-a000-${String(sessionCount).padStart(12, "0")}`;
    await lab.sessions.create({
      id: sessionId,
      taskId: TASK,
      prompt: "Fix the login",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
    const subject: Subject = {
      lab,
      sessionId,
      live: null,
      dying: null,
      tokens: [],
      observe,
    };
    try {
      for (const action of actions) {
        lab.bed.clock.advance(TICK_MS);
        if (
          subject.dying !== null &&
          endsAClaude(action, subject.live !== null)
        ) {
          await played.lateEnd(subject, { kind: "lateEnd" });
          await observeSession(subject, "lateEnd");
          lab.bed.clock.advance(TICK_MS);
        }
        await dispatch(played, { subject, action });
        await observeSession(subject, action.kind);
      }
      const events = await lab.sessions.eventsOf(sessionId);
      observe(
        "events",
        events.map(({ event, status }) => [event, status]),
      );
    } finally {
      await lateEnd(subject);
      await hungUp(subject);
      await lab.sessions.view(null);
      await lab.reset();
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "life of a session through its terminals",
  owns: [
    "packages/core/src/modules/session/session.service.ts",
    "packages/core/src/modules/terminal/terminal.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    opened: "one-claude-per-session",
    "after-open*": "one-claude-per-session",
    "open-failed": "a-failed-start-leaves-the-session-as-it-was",
    "after-openFails": "a-failed-start-leaves-the-session-as-it-was",
    "after-exit": "the-end-of-its-claude-turns-a-session-off",
    "after-closeTerminal": "the-end-of-its-claude-turns-a-session-off",
    "after-turn*": "the-end-of-its-claude-turns-a-session-off",
    "after-lateEnd": "a-late-end-touches-no-newer-claude",
    "after-archive": "archived-stays-off",
    "after-restore": "archived-stays-off",
    "after-report": "the-status-follows-the-reports",
    "after-view": "the-status-follows-the-reports",
    events: "every-report-and-every-end-is-kept",
  },
  histories,
  constructed: {
    "a late end beside a newer claude that works": {
      actions: [
        { kind: "open" },
        { kind: "turnOff", late: true },
        { kind: "turnOn" },
        { kind: "open" },
        { kind: "report", event: "UserPromptSubmit" },
        { kind: "lateEnd" },
        { kind: "report", event: "Stop" },
        { kind: "exit", code: 1 },
      ],
    },
    "a late end of a session turned on again": {
      actions: [
        { kind: "open" },
        { kind: "report", event: "UserPromptSubmit" },
        { kind: "turnOff", late: true },
        { kind: "turnOn" },
        { kind: "lateEnd" },
        { kind: "open" },
      ],
    },
    "a crash announced by SessionEnd, then an archive while it runs again": {
      actions: [
        { kind: "open" },
        { kind: "report", event: "SessionEnd" },
        { kind: "exit", code: 1 },
        { kind: "turnOn" },
        { kind: "open" },
        { kind: "archive" },
        { kind: "turnOn" },
        { kind: "open" },
        { kind: "restore" },
        { kind: "report", event: "Stop" },
      ],
    },
    "a first start that fails, then two at once": {
      actions: [
        { kind: "openFails" },
        { kind: "openTwice" },
        { kind: "closeTerminal" },
        { kind: "turnOn" },
        { kind: "openLeaving", leave: "turnOff", at: "spawning" },
        { kind: "turnOn" },
        { kind: "openLeaving", leave: "archive", at: "spawning" },
      ],
    },
    "a turn off, then an archive, that land before the start": {
      actions: [
        { kind: "openLeaving", leave: "turnOff", at: "before" },
        { kind: "turnOn" },
        { kind: "openLeaving", leave: "turnOff", at: "waiting" },
        { kind: "turnOn" },
        { kind: "openLeaving", leave: "archive", at: "waiting" },
        { kind: "restore" },
        { kind: "turnOn" },
        { kind: "openLeaving", leave: "archive", at: "before" },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith({}),
  reach: {
    states: [
      "created",
      "started",
      "resumed",
      "failed to start",
      "refused: off",
      "refused: already running",
      "started while the one before was dying",
      "hung up, its end late",
      "late end beside a newer claude",
      "late end after a turn on",
      "failed by its end",
      "archived",
      "archived while running",
      "turn on refused by the archive",
      "restored",
      "report with a forgotten token",
      "opened twice at once",
      "turnOff at an open, before",
      "turnOff at an open, waiting",
      "turnOff at an open, spawning",
      "archive at an open, before",
      "archive at an open, waiting",
      "archive at an open, spawning",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "an archive that leaves running the claude that starts meanwhile",
      laws: ["one-claude-per-session"],
      driver: driverWith({
        openLeaving: async (subject, { leave, at }) => {
          const outcome = await opensLeaving(subject, {
            at,
            call: () =>
              at === "spawning" ? Promise.resolve() : leaves(subject, leave),
          });
          subject.observe("opened", {
            outcome,
            leftRunning: leftRunning(subject),
          });
          await leaves(subject, leave);
          await hungUp(subject);
        },
      }),
    },
    {
      name: "a late end taken for the end of the newer claude",
      laws: ["a-late-end-touches-no-newer-claude"],
      driver: driverWith({
        lateEnd: async (subject) => {
          const beside = subject.live !== null && subject.dying !== null;
          await lateEnd(subject);
          if (beside) {
            await subject.lab.sessions.turn(subject.sessionId, "off");
            await hungUp(subject);
          }
        },
      }),
    },
    {
      name: "an archive that does not last",
      laws: ["archived-stays-off"],
      driver: driverWith({
        archive: async ({ lab, sessionId }) => {
          await lab.sessions.archive(sessionId);
          await lab.sessions.restore({ taskId: TASK, sessionId });
        },
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

const OPEN: Action = { kind: "open" };

exhaustiveSuite<History, Action[], Action>(ORACLE, {
  starts: {
    "a session never opened": [],
    "a session at work": [OPEN, { kind: "report", event: "UserPromptSubmit" }],
    "a session on again while its claude dies": [
      OPEN,
      { kind: "turnOff", late: true },
      { kind: "turnOn" },
    ],
  },
  actions: {
    open: OPEN,
    "open, not spawned": { kind: "openFails" },
    "open twice at once": { kind: "openTwice" },
    "open, turned off before it starts": {
      kind: "openLeaving",
      leave: "turnOff",
      at: "waiting",
    },
    "open, turned off as it starts": {
      kind: "openLeaving",
      leave: "turnOff",
      at: "spawning",
    },
    "open, archived before it starts": {
      kind: "openLeaving",
      leave: "archive",
      at: "waiting",
    },
    "open, archived as it starts": {
      kind: "openLeaving",
      leave: "archive",
      at: "spawning",
    },
    "its claude ends": { kind: "exit", code: 0 },
    "its claude crashes": { kind: "exit", code: 1 },
    "close the terminal": { kind: "closeTerminal" },
    "turn off": { kind: "turnOff", late: false },
    "turn off, its claude ends late": { kind: "turnOff", late: true },
    "the late end": { kind: "lateEnd" },
    "turn on": { kind: "turnOn" },
    archive: { kind: "archive" },
    restore: { kind: "restore" },
    "a prompt": { kind: "report", event: "UserPromptSubmit" },
    "a permission asked": { kind: "report", event: "PermissionRequest" },
    "a reply ended": { kind: "report", event: "Stop" },
    "a reply failed": { kind: "report", event: "StopFailure" },
    "an end announced": { kind: "report", event: "SessionEnd" },
    "show it": { kind: "view", shown: true },
  },
  history: ({ start, actions }) => ({ actions: [...start, ...actions] }),
  admissible: null,
  state: null,
});
