import { TerminalAggregate } from "@repo/core/modules/terminal/domain/terminal/terminal.aggregate";
import { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import type { TerminalProgram } from "@repo/core/modules/terminal/domain/terminal/terminal.types";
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

type ActionKind =
  | "attach"
  | "detach"
  | "beginClose"
  | "foundProgramEnded"
  | "close";

interface Action {
  kind: ActionKind;
  at: number;
}

interface History {
  program: TerminalProgram;
  at: number;
  actions: Action[];
}

const KINDS: readonly ActionKind[] = [
  "attach",
  "detach",
  "beginClose",
  "foundProgramEnded",
  "close",
];
const ID = "terminal-1";
const LATEST = 2_000_000;
const MAX_ACTIONS = 10;

const LAWS: Law[] = [
  {
    id: "opens-attached",
    statement:
      "a terminal opens attached to its page, with the program it runs, which it has not stopped",
    authority:
      'terminal.aggregate.spec "opens attached to its page"; terminal GLOSSARY "Program" and "Terminal port"',
  },
  {
    id: "moves-between-attached-and-detached",
    statement:
      "a terminal still there is detached when its page goes and attached when one comes, again and again, dated only when its state changes",
    authority:
      'ADR-0013: "A terminal whose port closes without `terminal.close` is therefore detached, not ended" and "An attach to a terminal that still has a port replaces it"; terminal.aggregate.spec "keeps its updatedAt when told to enter the state it is in"',
  },
  {
    id: "a-close-begun-is-final",
    statement:
      "once its close began or it is closed, a terminal refuses to attach, detach or begin a close as gone, and stays as it was",
    authority:
      'ADR-0013: "a close begun is final, an attach then is gone too"; terminal GLOSSARY "Gone terminal"; terminal.aggregate.spec "refuses to attach, detach or close again a %s terminal, as gone"',
  },
  {
    id: "tells-who-ended-the-program",
    statement:
      "a terminal stopped its program once its close began, unless the close found the program already ended",
    authority:
      'terminal GLOSSARY: "Closing a session\'s terminal gives its session no exit, so it never fails, unless the close found its program already ended"',
  },
];

interface Model {
  state: "attached" | "detached" | "closing" | "closed";
  stopped: boolean;
  updatedAt: number;
}

function isPossible({ state }: Model, kind: ActionKind): boolean {
  return kind !== "foundProgramEnded" || state === "closing";
}

function step(model: Model, { kind, at }: Action): boolean {
  if (kind === "foundProgramEnded") {
    model.stopped = false;
    return true;
  }
  const isGone = model.state === "closing" || model.state === "closed";
  if (isGone && kind !== "close") return false;
  const next = {
    attach: "attached",
    detach: "detached",
    beginClose: "closing",
    close: "closed",
  } as const;
  if (kind === "beginClose") model.stopped = true;
  if (model.state !== next[kind]) model.updatedAt = at;
  model.state = next[kind];
  return true;
}

function possible(actions: readonly Action[]): Action[] {
  const model: Model = { state: "attached", stopped: false, updatedAt: 0 };
  return actions.filter((action) => {
    const isKept = isPossible(model, action.kind);
    if (isKept) step(model, action);
    return isKept;
  });
}

function recordOf({ state, stopped, updatedAt }: Model): object {
  return {
    isAttached: state === "attached",
    isDetached: state === "detached",
    isClosing: state === "closing",
    stopped,
    updatedAt,
  };
}

function simulate({ program, at, actions }: History): {
  observations: Observation[];
  states: string[];
  model: Model;
} {
  const model: Model = { state: "attached", stopped: false, updatedAt: at };
  const states: string[] = [];
  const observations: Observation[] = [
    { checkpoint: "opened", value: { id: ID, program, ...recordOf(model) } },
  ];
  for (const action of actions) {
    const { state } = model;
    const isDone = step(model, action);
    states.push(`${action.kind} while ${state}`);
    observations.push({
      checkpoint: isDone ? action.kind : "refused",
      value: recordOf(model),
    });
  }
  return { observations, states, model };
}

type Open = (input: {
  program: TerminalProgram;
  at: Date;
}) => TerminalAggregate;

function recordOfTerminal(terminal: TerminalAggregate): object {
  return {
    isAttached: terminal.isAttached,
    isDetached: terminal.isDetached,
    isClosing: terminal.isClosing,
    stopped: terminal.stoppedItsProgram,
    updatedAt: terminal.updatedAt.getTime(),
  };
}

function play(terminal: TerminalAggregate, { kind, at }: Action): void {
  const date = new Date(at);
  switch (kind) {
    case "attach":
      terminal.attach(date);
      return;
    case "detach":
      terminal.detach(date);
      return;
    case "beginClose":
      terminal.beginClose(date);
      return;
    case "foundProgramEnded":
      terminal.closeFoundProgramEnded();
      return;
    case "close":
      terminal.close(date);
      return;
  }
}

function driverWith(open: Open): Driver<History> {
  return ({ program, at, actions }, observe) => {
    const terminal = open({ program, at: new Date(at) });
    observe("opened", {
      id: terminal.id,
      program: terminal.program,
      ...recordOfTerminal(terminal),
    });
    for (const action of actions) {
      let checkpoint: string = action.kind;
      try {
        play(terminal, action);
      } catch (error) {
        if (!(error instanceof TerminalGoneException)) throw error;
        checkpoint = "refused";
      }
      observe(checkpoint, recordOfTerminal(terminal));
    }
  };
}

class AttachesWhileClosing extends TerminalAggregate {
  public override attach(at: Date): void {
    if (this.isClosing) this.props.state = "detached";
    super.attach(at);
  }
}

class StopsOnlyOnceClosed extends TerminalAggregate {
  public override beginClose(at: Date): void {
    super.beginClose(at);
    this.props.stoppedItsProgram = false;
  }
}

class DatesEveryAttach extends TerminalAggregate {
  public override attach(at: Date): void {
    super.attach(at);
    this.touch(at);
  }
}

function openAs(
  Terminal:
    | typeof AttachesWhileClosing
    | typeof StopsOnlyOnceClosed
    | typeof DatesEveryAttach,
): Open {
  return ({ program, at }) =>
    new Terminal({
      id: ID,
      props: { program, state: "attached", stoppedItsProgram: false },
      createdAt: at,
      updatedAt: at,
    });
}

function historyOf(kinds: readonly ActionKind[]): History {
  return {
    program: "claude",
    at: 1,
    actions: kinds.map((kind, index) => ({ kind, at: index + 2 })),
  };
}

const ORACLE: Oracle<History> = {
  name: "terminal",
  owns: [
    "packages/core/src/modules/terminal/domain/terminal/terminal.aggregate.ts",
  ],
  laws: LAWS,
  limits:
    "A close finds the program ended only while the terminal is closing, as the terminal service calls it. The grace period, the ports and the reaping belong to the terminal service.",
  checkpoints: {
    opened: "opens-attached",
    attach: "moves-between-attached-and-detached",
    detach: "moves-between-attached-and-detached",
    refused: "a-close-begun-is-final",
    beginClose: "tells-who-ended-the-program",
    foundProgramEnded: "tells-who-ended-the-program",
    close: "tells-who-ended-the-program",
  },
  histories: fc.record({
    program: fc.constantFrom("claude" as const, "shell" as const),
    at: fc.nat(LATEST),
    actions: fc
      .array(
        fc.record({ kind: fc.constantFrom(...KINDS), at: fc.nat(LATEST) }),
        { maxLength: MAX_ACTIONS },
      )
      .map((actions) => possible(actions)),
  }),
  constructed: {
    "a page that reloads, then closes a program already ended": historyOf([
      "attach",
      "detach",
      "detach",
      "attach",
      "beginClose",
      "foundProgramEnded",
      "attach",
      "detach",
      "beginClose",
      "close",
      "close",
      "attach",
    ]),
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(({ program, at }) =>
    TerminalAggregate.open({ id: ID, program, at }),
  ),
  reach: {
    states: [
      ...["attach", "detach", "beginClose", "close"].flatMap((kind) =>
        ["attached", "detached", "closing", "closed"].map(
          (state) => `${kind} while ${state}`,
        ),
      ),
      "foundProgramEnded while closing",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a terminal attached again while it closes",
      laws: ["a-close-begun-is-final"],
      driver: driverWith(openAs(AttachesWhileClosing)),
    },
    {
      name: "a close that never says it stopped the program",
      laws: ["tells-who-ended-the-program"],
      driver: driverWith(openAs(StopsOnlyOnceClosed)),
    },
    {
      name: "an attach that always moves the date",
      laws: ["moves-between-attached-and-detached"],
      driver: driverWith(openAs(DatesEveryAttach)),
    },
  ],
};

oracleSuite(ORACLE);

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, TerminalProgram, ActionKind>(ORACLE, {
  starts: { claude: "claude", shell: "shell" },
  actions: Object.fromEntries(KINDS.map((kind) => [kind, kind])),
  history: ({ start, actions }) => ({
    program: start,
    at: FIRST_INSTANT,
    actions: actions.map((kind, index) => ({
      kind,
      at: FIRST_INSTANT + index + 1,
    })),
  }),
  admissible: ({ actions }) =>
    possible(actions.map((kind) => ({ kind, at: 0 }))).length ===
    actions.length,
  state: {
    model: (history) =>
      ranked(
        [
          history.program,
          simulate(history).model,
          history.actions.at(-1)?.at ?? history.at,
        ],
        isInstant,
      ),
    observed: (trace) => ranked(trace.at(-1)?.value, isInstant),
  },
});
