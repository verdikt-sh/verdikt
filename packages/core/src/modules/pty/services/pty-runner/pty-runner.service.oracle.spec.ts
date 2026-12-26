import { EventEmitter } from "node:events";

import type { SpawnedPty } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import {
  type FakePty,
  FakePtyAdapter,
} from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { PtyRunnerService } from "@repo/core/modules/pty/services/pty-runner/pty-runner.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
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
import * as fc from "fast-check";

type Action =
  | { kind: "print"; char: string; chars: number }
  | { kind: "type" }
  | { kind: "read" }
  | { kind: "hide" }
  | { kind: "show" }
  | { kind: "resize"; cols: number }
  | { kind: "pageCloses" }
  | { kind: "attach" }
  | { kind: "exit"; code: number }
  | { kind: "turn" }
  | { kind: "settle" };

interface History {
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "a-shown-page-ends-with-everything-printed",
    statement:
      "once a shown page read what it was sent, its last snapshot and what followed are everything the program printed, in order, neither lost nor doubled, however often it was hidden, shown, resized, closed and attached again",
    authority:
      'ADR-0011: "Nothing is dropped"; ADR-0012: "yet show the whole, current conversation the moment it comes back"; ADR-0013: "the PTY process answers on that port with a { snapshot }, then the live output"',
  },
  {
    id: "a-hidden-page-is-sent-no-output",
    statement: "from the moment it is hidden, a page is sent no output",
    authority:
      'ADR-0012: "{ visible: false } stops all output to the page"; terminal GLOSSARY "Hidden terminal"',
  },
  {
    id: "the-exit-is-said-once-after-the-last-output",
    statement:
      "the first page to attach after an exit while away gets everything printed, then the exit once, then its port closes",
    authority:
      'ADR-0013: "an attach then gets the { snapshot }, any output that followed, the { exit } frame, and the port closes"',
  },
  {
    id: "an-attach-past-the-end-is-closed",
    statement:
      "a port brought to a program whose exit a page was there for is closed with nothing on it",
    authority:
      'pty-runner-attach spec: "closes the port brought to a program that exited while its page was there"; ADR-0013: "once [...] its program ended, an attach is refused"',
  },
  {
    id: "the-host-hears-of-each-port-the-page-closed",
    statement:
      "the host is told each time the page closes its port while the program runs, and never of a port an attach replaced",
    authority:
      'ADR-0013: "the PTY process tells the host", "closes the old one without reporting it"',
  },
  {
    id: "the-last-screen-is-handed-over-once",
    statement:
      "a program that exits hands over its last screen once, with everything it printed, or none when it printed nothing, and its screen is let go of once its pages are done",
    authority:
      'ADR-0257: "A blank screen is never handed over"; ADR-0113: "waits until its screen has parsed the last output", "The screen is let go of only once they are handed over"',
  },
  {
    id: "no-program-is-left-paused",
    statement:
      "a program reads on once its page read everything and its screen caught up",
    authority:
      'ADR-0014: "pauses the program once more than 100,000 characters wait for the page or for the screen [...] and resumes it under 5,000"',
  },
];

const LIMITS =
  "One terminal at a time, so the room shared between terminals is out of reach. The program prints nothing after its exit and no unfinished escape sequence.";

const RUNS = 200;
const MAX_ACTIONS = 16;
const TURNS_TO_SETTLE = 12;
const LARGE = 45_000;
const ROWS = 24;
const LONG_RUN = /(.)\1{99,}/gu;
const TYPED = "?";

const histories: fc.Arbitrary<History> = fc.record({
  actions: fc.array(
    fc.oneof(
      {
        weight: 6,
        arbitrary: fc.record({
          kind: fc.constant("print" as const),
          char: fc.constantFrom("a", "b", "c", "d", "e"),
          chars: fc.constantFrom(1, 3, LARGE),
        }),
      },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "type" }) },
      { weight: 2, arbitrary: fc.constant<Action>({ kind: "read" }) },
      { weight: 2, arbitrary: fc.constant<Action>({ kind: "hide" }) },
      { weight: 3, arbitrary: fc.constant<Action>({ kind: "show" }) },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant("resize" as const),
          cols: fc.integer({ min: 20, max: 200 }),
        }),
      },
      { weight: 2, arbitrary: fc.constant<Action>({ kind: "pageCloses" }) },
      { weight: 3, arbitrary: fc.constant<Action>({ kind: "attach" }) },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant("exit" as const),
          code: fc.constantFrom(0, 3),
        }),
      },
      { weight: 4, arbitrary: fc.constant<Action>({ kind: "turn" }) },
      { weight: 1, arbitrary: fc.constant<Action>({ kind: "settle" }) },
    ),
    { maxLength: MAX_ACTIONS },
  ),
});

function shortened(text: string): string {
  return text.replaceAll(
    LONG_RUN,
    (run, char: string) => `${char}*${String(run.length)}`,
  );
}

type PagePlace = "shown" | "hidden" | "away" | "done";

interface Model {
  printed: string;
  code: number | null;
  page: PagePlace;
  heard: number;
  states: string[];
  observe: Observe;
}

function isConnected({ page }: Model): boolean {
  return page === "shown" || page === "hidden";
}

function modelPrints(model: Model, text: string): void {
  if (model.code === null) model.printed += text;
}

function modelSettles(model: Model): void {
  if (!isConnected(model)) return;
  const exits = model.code === null ? [] : [model.code];
  if (model.page === "hidden") {
    model.states.push(
      model.code === null ? "settled hidden" : "exit told to a hidden page",
    );
    model.observe("hidden-page", { outputSinceHidden: 0, exits });
    return;
  }
  model.states.push("settled shown");
  model.observe("shown-page", {
    text: shortened(model.printed),
    exits,
    closed: model.code !== null,
  });
  if (model.code !== null) model.page = "done";
}

function modelAttaches(model: Model): void {
  if (model.code === null) {
    model.states.push(
      model.page === "away" ? "attached again" : "attached over an open port",
    );
    model.page = "shown";
    return;
  }
  if (model.page === "away") {
    model.states.push("attached to a program that exited while away");
    model.page = "done";
    model.observe("final-page", {
      text: shortened(model.printed),
      exits: [model.code],
      closed: true,
    });
    return;
  }
  model.states.push("attached past the end");
  model.observe("refused-page", { frames: 0, closed: true });
}

function nothing(): void {
  return undefined;
}

const MODEL: Handlers<Action, Model, void> = {
  print: (model, { char, chars }) => {
    modelPrints(model, char.repeat(chars));
  },
  type: (model) => {
    if (isConnected(model)) modelPrints(model, TYPED);
  },
  read: nothing,
  turn: nothing,
  resize: nothing,
  hide: (model) => {
    if (isConnected(model)) model.page = "hidden";
  },
  show: (model) => {
    if (isConnected(model)) model.page = "shown";
  },
  pageCloses: (model) => {
    if (!isConnected(model)) return;
    if (model.code === null) model.heard += 1;
    model.page = model.code === null ? "away" : "done";
  },
  attach: modelAttaches,
  exit: (model, { code }) => {
    if (model.code !== null) return;
    model.code = code;
    model.states.push(`exited ${model.page}`);
  },
  settle: modelSettles,
};

function simulate({ actions }: History): {
  observations: Observation[];
  states: string[];
} {
  const observations: Observation[] = [];
  const model: Model = {
    printed: "",
    code: null,
    page: "shown",
    heard: 0,
    states: ["opened"],
    observe: (checkpoint, value) => {
      observations.push({ checkpoint, value });
    },
  };
  for (const action of actions) dispatch(MODEL, { subject: model, action });
  if (model.page === "away") modelAttaches(model);
  if (model.page === "hidden") model.page = "shown";
  modelSettles(model);
  model.observe("host-heard", model.heard);
  model.observe("paused", false);
  model.observe("last-screen", {
    handedOver:
      model.code === null || model.printed.trim() === ""
        ? []
        : [shortened(model.printed)],
    letGo: model.code !== null,
  });
  return { observations, states: model.states };
}

class PagePort extends EventEmitter {
  public text = "";
  public received = 0;
  public frames = 0;
  public outputSinceHidden = 0;
  public hidden = false;
  public closed = false;
  public done = false;
  public readonly exits: unknown[] = [];

  public start(): void {
    this.emit("started");
  }

  public postMessage(frame: unknown): void {
    if (this.closed) return;
    this.frames += 1;
    if (typeof frame === "string") {
      this.text += frame;
      this.received += frame.length;
      this.outputSinceHidden += frame.length;
      return;
    }
    const { snapshot, exit } = frame as {
      snapshot?: string;
      exit?: { code: number };
    };
    if (snapshot !== undefined) {
      this.text = snapshot;
      this.outputSinceHidden += snapshot.length;
    }
    if (exit !== undefined) this.exits.push(exit.code);
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    queueMicrotask(() => {
      this.emit("close");
    });
  }

  public leaves(): void {
    this.closed = true;
    this.done = true;
    this.emit("close");
  }

  public sends(frame: unknown): void {
    if (!this.closed) this.emit("message", { data: frame });
  }

  public shows(): object {
    return {
      text: shortened(this.text),
      exits: [...this.exits],
      closed: this.closed,
    };
  }
}

interface Subject {
  page: PagePort;
  pty: FakePty;
  spawned: SpawnedPty;
  exited: boolean;
  away: boolean;
  observe: Observe;
}

function turn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function readAll(page: PagePort): Promise<void> {
  for (let index = 0; index < TURNS_TO_SETTLE; index += 1) {
    page.sends(page.received);
    await turn();
  }
}

async function settles({ page, observe }: Subject): Promise<void> {
  if (page.done) return;
  await readAll(page);
  if (page.hidden) {
    observe("hidden-page", {
      outputSinceHidden: page.outputSinceHidden,
      exits: [...page.exits],
    });
    return;
  }
  observe("shown-page", page.shows());
  page.done = page.closed;
}

async function attaches(subject: Subject): Promise<void> {
  const port = new PagePort();
  const { away, exited, observe } = subject;
  if (!exited) {
    subject.page = port;
    subject.away = false;
    subject.spawned.attach(port);
    return;
  }
  subject.away = false;
  subject.spawned.attach(port);
  await readAll(port);
  if (away) observe("final-page", port.shows());
  else observe("refused-page", { frames: port.frames, closed: port.closed });
}

type Play = Handlers<Action, Subject, void | Promise<void>>;

const DRIVER: Play = {
  print: ({ pty, exited }, { char, chars }) => {
    if (!exited) pty.emit(char.repeat(chars));
  },
  type: ({ page }) => {
    page.sends(TYPED);
  },
  read: ({ page }) => {
    page.sends(page.received);
  },
  hide: ({ page }) => {
    page.hidden = true;
    page.outputSinceHidden = 0;
    page.sends({ visible: false });
  },
  show: ({ page }) => {
    page.hidden = false;
    page.sends({ visible: true });
  },
  resize: ({ spawned }, { cols }) => {
    spawned.resize({ cols, rows: ROWS });
  },
  pageCloses: (subject) => {
    if (subject.page.done) return;
    subject.away = !subject.exited;
    subject.page.leaves();
  },
  attach: attaches,
  exit: async (subject, { code }) => {
    if (subject.exited) return;
    subject.exited = true;
    subject.pty.exit({ code, signal: null, error: null });
    await subject.pty.exited;
  },
  turn,
  settle: settles,
};

function driverWith(handlers: Partial<Play>): Driver<History> {
  const played = { ...DRIVER, ...handlers };
  return async ({ actions }, observe) => {
    const ptys = new FakePtyAdapter();
    const screens = new FakePtyScreenAdapter();
    const handedOver: string[] = [];
    let heard = 0;
    const page = new PagePort();
    const spawned = new PtyRunnerService(
      ptys,
      screens,
      new FakeLoggerAdapter(),
    ).run({
      terminalId: "terminal-1",
      terminalPort: page,
      command: "claude",
      args: [],
      cwd: "/",
      env: {},
      size: { cols: 80, rows: ROWS },
      onPortClosed: () => {
        heard += 1;
      },
      onLastScreen: (last) => {
        handedOver.push(shortened(last));
      },
    });
    const [pty] = ptys.spawned;
    const [screen] = screens.opened;
    if (pty === undefined || screen === undefined) {
      throw new Error("no program was spawned");
    }
    const subject: Subject = {
      page,
      pty,
      spawned,
      exited: false,
      away: false,
      observe,
    };
    for (const action of actions) await dispatch(played, { subject, action });
    if (subject.away) await played.attach(subject, { kind: "attach" });
    if (subject.page.hidden) await played.show(subject, { kind: "show" });
    await settles(subject);
    await readAll(subject.page);
    observe("host-heard", heard);
    observe("paused", pty.paused);
    observe("last-screen", { handedOver, letGo: screen.disposed });
  };
}

const FLOOD: Action[] = Array.from({ length: 6 }, () => ({
  kind: "print",
  char: "a",
  chars: LARGE,
}));

const ORACLE: Oracle<History> = {
  name: "terminal output from the program to its pages",
  owns: [
    "packages/core/src/modules/pty/services/pty-runner/pty-runner.service.ts",
    "packages/core/src/modules/pty/services/pty-runner/pty-snapshot.service.ts",
    "packages/core/src/modules/pty/services/pty-runner/pty-last-screen.service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    "shown-page": "a-shown-page-ends-with-everything-printed",
    "hidden-page": "a-hidden-page-is-sent-no-output",
    "final-page": "the-exit-is-said-once-after-the-last-output",
    "refused-page": "an-attach-past-the-end-is-closed",
    "host-heard": "the-host-hears-of-each-port-the-page-closed",
    paused: "no-program-is-left-paused",
    "last-screen": "the-last-screen-is-handed-over-once",
  },
  histories,
  constructed: {
    "printed while a snapshot is taken, then hidden and shown": {
      actions: [
        { kind: "print", char: "a", chars: 3 },
        { kind: "hide" },
        { kind: "print", char: "b", chars: 3 },
        { kind: "show" },
        { kind: "print", char: "c", chars: 1 },
        { kind: "turn" },
        { kind: "print", char: "d", chars: 1 },
        { kind: "hide" },
        { kind: "settle" },
        { kind: "print", char: "e", chars: 1 },
        { kind: "show" },
      ],
    },
    "a flood past the window whose page goes away, then an exit": {
      actions: [
        ...FLOOD,
        { kind: "pageCloses" },
        { kind: "print", char: "b", chars: 3 },
        { kind: "exit", code: 3 },
        { kind: "attach" },
        { kind: "attach" },
      ],
    },
    "an exit while the snapshot of a resized terminal is taken": {
      actions: [
        { kind: "print", char: "a", chars: 3 },
        { kind: "attach" },
        { kind: "print", char: "b", chars: 1 },
        { kind: "resize", cols: 120 },
        { kind: "print", char: "c", chars: 1 },
        { kind: "exit", code: 0 },
        { kind: "settle" },
        { kind: "attach" },
      ],
    },
    "an exit while hidden": {
      actions: [
        { kind: "print", char: "a", chars: 3 },
        { kind: "hide" },
        { kind: "type" },
        { kind: "exit", code: 3 },
        { kind: "settle" },
        { kind: "attach" },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith({}),
  reach: {
    states: [
      "opened",
      "settled shown",
      "settled hidden",
      "exit told to a hidden page",
      "attached again",
      "attached over an open port",
      "attached to a program that exited while away",
      "attached past the end",
      "exited shown",
      "exited hidden",
      "exited away",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a terminal that loses what is printed while it is hidden",
      laws: [
        "a-shown-page-ends-with-everything-printed",
        "the-last-screen-is-handed-over-once",
      ],
      driver: driverWith({
        print: ({ pty, page, exited }, { char, chars }) => {
          if (!exited && !page.hidden) pty.emit(char.repeat(chars));
        },
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

const PAST_THE_WINDOW = 240_000;
const CHARS = "abcdefghijklmnopqrstuvwxyz";

type Asked =
  | Exclude<Action, { kind: "print" }>
  | { kind: "print"; chars: number };

exhaustiveSuite<History, null, Asked>(ORACLE, {
  starts: { "a shown page": null },
  actions: {
    "print 1": { kind: "print", chars: 1 },
    "print past the window": { kind: "print", chars: PAST_THE_WINDOW },
    type: { kind: "type" },
    read: { kind: "read" },
    hide: { kind: "hide" },
    show: { kind: "show" },
    resize: { kind: "resize", cols: 120 },
    "the page closes": { kind: "pageCloses" },
    attach: { kind: "attach" },
    "exit 0": { kind: "exit", code: 0 },
    "exit 3": { kind: "exit", code: 3 },
    turn: { kind: "turn" },
    settle: { kind: "settle" },
  },
  history: ({ actions }) => ({
    actions: actions.map((asked, index) =>
      asked.kind === "print"
        ? { ...asked, char: CHARS.charAt(index % CHARS.length) }
        : asked,
    ),
  }),
  admissible: null,
  state: null,
});
