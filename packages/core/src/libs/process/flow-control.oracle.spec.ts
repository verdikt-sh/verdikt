import {
  FLOW_LIMITS,
  FlowControl,
  type FlowStep,
} from "@repo/core/libs/process/flow-control";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action = { terminal: number } & (
  | { kind: "print"; unit: string; count: number; cut: number }
  | { kind: "screen"; waiting: number }
  | { kind: "read"; share: number }
  | { kind: "hide" }
  | { kind: "show" }
  | { kind: "finish" }
  | { kind: "closePort" }
  | { kind: "attach" }
);

type History = readonly Action[];

const LAWS: Law[] = [
  {
    id: "output-goes-out-whole-and-in-order",
    statement:
      "a shown terminal gets everything printed since it was last shown, in order and never cut inside a surrogate pair, as far as its window of 131,072 unread characters allows",
    authority:
      'ADR-0014: "sends at most 131,072 characters the page has not acknowledged per terminal"; ADR-0011: "holds the rest", "after the program exits, what waits is still sent within the window"; ADR-0012: "what waited for the page is dropped when the terminal is hidden or shown again"',
  },
  {
    id: "the-program-is-paused-by-what-waits",
    statement:
      "a program is paused once more than 100,000 characters wait for the page or the screen, whichever is more, and resumed under 5,000",
    authority:
      'ADR-0014: "pauses the program once more than 100,000 characters wait for the page or for the screen, whichever is more, and resumes it under 5,000"',
  },
  {
    id: "the-end-follows-the-last-output",
    statement:
      "an ended terminal is drained once, with the last of what waited, and released once the page has read it all while shown",
    authority:
      'ADR-0011: "the exit frame follows the last of it, and the terminal keeps its share until the page has acknowledged everything or its port closes"; ADR-0012: "the port of a program that exits while hidden closes only once the page has shown it"',
  },
  {
    id: "pieces-do-not-matter",
    statement:
      "output cut in two between any two characters reaches the page as the same text, and leaves its program in the same state",
    authority:
      'flow-control.spec.ts: "keeps the order of many small pieces sent across many acknowledgements"; ADR-0011 counts characters, never pieces',
  },
  {
    id: "terminals-do-not-touch-each-other",
    statement:
      "while the total window has room, what happens to a terminal changes nothing for another",
    authority:
      'ADR-0014: "terminals whose page stops acknowledging hold at most their own window and never take the room of another"',
  },
];

const LIMITS =
  "Three terminals, so the total window of 8,388,608 characters is never full: flow-control.spec.ts covers the turns between terminals that wait for it.";

const TERMINALS = 3;
const PAIR = "\u{1F600}";
const HIGH_FIRST = 0xd8_00;
const HIGH_LAST = 0xdb_ff;

const terminal = fc.nat(TERMINALS - 1);
const amount = fc.oneof(
  fc.integer({ min: 0, max: 10 }),
  fc.integer({ min: 4990, max: 5010 }),
  fc.integer({ min: 99_990, max: 100_010 }),
  fc.integer({ min: 131_062, max: 131_082 }),
  fc.integer({ min: 0, max: 240_000 }),
);

function plain<Kind extends string>(
  kind: Kind,
): fc.Arbitrary<{ kind: Kind; terminal: number }> {
  return fc.record({ kind: fc.constant(kind), terminal });
}

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 5,
      arbitrary: fc.record({
        kind: fc.constant("print" as const),
        terminal,
        unit: fc.constantFrom("a", "bc", PAIR, `d${PAIR}`),
        count: amount,
        cut: fc.nat(240_000),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant("read" as const),
        terminal,
        share: fc.constantFrom(0, 0.3, 0.97, 1),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant("screen" as const),
        terminal,
        waiting: amount,
      }),
    },
    { weight: 1, arbitrary: plain("hide") },
    { weight: 2, arbitrary: plain("show") },
    { weight: 1, arbitrary: plain("finish") },
    { weight: 1, arbitrary: plain("closePort") },
    { weight: 1, arbitrary: plain("attach") },
  ),
  { maxLength: 14 },
);

interface Terminal {
  waiting: string;
  unread: number;
  screen: number;
  shown: boolean;
  open: boolean;
  paused: boolean;
  ended: boolean;
  drained: boolean;
  gone: boolean;
}

interface Effect {
  text: string;
  producer: "pause" | "resume" | null;
  drained: boolean;
  released: boolean;
}

const NO_EFFECT: Effect = {
  text: "",
  producer: null,
  drained: false,
  released: false,
};

function freshTerminal(): Terminal {
  return {
    waiting: "",
    unread: 0,
    screen: 0,
    shown: true,
    open: true,
    paused: false,
    ended: false,
    drained: false,
    gone: false,
  };
}

function textOf({ unit, count }: { unit: string; count: number }): string {
  return unit.repeat(count).slice(0, count);
}

function cutBefore(text: string, limit: number): number {
  if (text.length <= limit) return text.length;
  const last = text.charCodeAt(limit - 1);
  return last >= HIGH_FIRST && last <= HIGH_LAST ? limit - 1 : limit;
}

function settle(state: Terminal): Effect {
  const effect = { ...NO_EFFECT };
  const room = FLOW_LIMITS.inFlightPerTerminal - state.unread;
  if (state.shown && state.open && room > 0) {
    effect.text = state.waiting.slice(0, cutBefore(state.waiting, room));
    state.waiting = state.waiting.slice(effect.text.length);
    state.unread += effect.text.length;
  }
  const held = Math.max(state.waiting.length, state.screen);
  if (!state.ended && !state.paused && held > FLOW_LIMITS.pauseAbove) {
    state.paused = true;
    effect.producer = "pause";
  } else if (!state.ended && state.paused && held < FLOW_LIMITS.resumeBelow) {
    state.paused = false;
    effect.producer = "resume";
  }
  if (state.ended && !state.drained && state.waiting === "") {
    state.drained = true;
    effect.drained = true;
  }
  if (state.drained && state.shown && state.unread === 0) {
    state.gone = true;
    effect.released = true;
  }
  return effect;
}

function restart(state: Terminal): Effect {
  state.waiting = "";
  state.unread = 0;
  return settle(state);
}

function closePort(state: Terminal): Effect {
  if (!state.open) return NO_EFFECT;
  state.open = false;
  state.gone = state.ended;
  return state.gone ? NO_EFFECT : restart(state);
}

function finish(state: Terminal): Effect {
  if (state.ended) return NO_EFFECT;
  state.ended = true;
  state.gone = !state.open;
  return state.gone ? NO_EFFECT : settle(state);
}

function applyTo(state: Terminal, action: Action): Effect {
  if (state.gone) return NO_EFFECT;
  switch (action.kind) {
    case "print": {
      const text = textOf(action);
      if (state.ended || text === "") return NO_EFFECT;
      if (state.shown && state.open) state.waiting += text;
      return settle(state);
    }
    case "screen":
      state.screen = action.waiting;
      return settle(state);
    case "read": {
      const read = Math.floor(state.unread * action.share);
      if (read === 0) return NO_EFFECT;
      state.unread -= read;
      return settle(state);
    }
    case "finish":
      return finish(state);
    case "closePort":
      return closePort(state);
    case "attach":
      state.open = true;
      return restart(state);
    case "hide":
    case "show":
      state.shown = action.kind === "show";
      break;
  }
  return restart(state);
}

function digest(text: string): object {
  return {
    length: text.length,
    starts: text.slice(0, 4),
    ends: text.slice(-4),
  };
}

function model(history: History): Observation[] {
  const terminals = Array.from({ length: TERMINALS }, freshTerminal);
  return history.flatMap((action) => {
    const effect = applyTo(
      terminals[action.terminal] ?? freshTerminal(),
      action,
    );
    return [
      { checkpoint: "text", value: digest(effect.text) },
      { checkpoint: "producer", value: effect.producer },
      {
        checkpoint: "end",
        value: { drained: effect.drained, released: effect.released },
      },
      { checkpoint: "others", value: 0 },
      { checkpoint: "in-pieces", value: true },
    ];
  });
}

type Flow = Pick<
  FlowControl<number>,
  | "open"
  | "enqueue"
  | "screenWaiting"
  | "acknowledge"
  | "hide"
  | "show"
  | "finish"
  | "portClosed"
  | "attach"
>;

interface Page {
  sent: number;
  read: number;
}

interface Played {
  effect: Effect;
  others: number;
}

type Pieces = (text: string) => string[];

class Bench {
  private readonly pages = Array.from({ length: TERMINALS }, (): Page => ({
    sent: 0,
    read: 0,
  }));

  public constructor(private readonly flow: Flow) {
    for (const key of this.pages.keys()) flow.open(key);
  }

  public play(action: Action, pieces: Pieces): Played {
    const steps = this.stepsOf(action, pieces);
    const own = steps.filter((step) => step.key === action.terminal);
    const effect: Effect = {
      text: own.map((step) => step.chunk).join(""),
      producer:
        own.findLast((step) => step.producer !== null)?.producer ?? null,
      drained: own.some((step) => step.drained),
      released: own.some((step) => step.released),
    };
    this.page(action).sent += effect.text.length;
    return { effect, others: steps.length - own.length };
  }

  private page({ terminal: key }: Action): Page {
    return this.pages[key] ?? { sent: 0, read: 0 };
  }

  private stepsOf(action: Action, pieces: Pieces): FlowStep<number>[] {
    const { flow } = this;
    const key = action.terminal;
    const page = this.page(action);
    switch (action.kind) {
      case "print":
        return pieces(textOf(action)).flatMap((text) =>
          flow.enqueue(key, text),
        );
      case "screen":
        return flow.screenWaiting(key, action.waiting);
      case "read":
        page.read += Math.floor((page.sent - page.read) * action.share);
        return flow.acknowledge(key, page.read);
      case "finish":
        return flow.finish(key);
      case "hide":
        page.read = page.sent;
        return flow.hide(key);
      case "show":
        page.read = page.sent;
        return flow.show(key);
      case "closePort":
        page.read = page.sent;
        return flow.portClosed(key);
      case "attach":
        page.sent = 0;
        page.read = 0;
        break;
    }
    return flow.attach(key);
  }
}

function driverWith(
  build: () => Flow,
  buildCut: () => Flow = build,
): Driver<History> {
  return (history, observe) => {
    const whole = new Bench(build());
    const cut = new Bench(buildCut());
    for (const action of history) {
      const { effect, others } = whole.play(action, (text) => [text]);
      const inPieces = cut.play(action, (text) => {
        const at =
          action.kind === "print"
            ? cutBefore(text, action.cut % (text.length + 1))
            : 0;
        return [text.slice(0, at), text.slice(at)];
      });
      observe("text", digest(effect.text));
      observe("producer", effect.producer);
      observe("end", { drained: effect.drained, released: effect.released });
      observe("others", others);
      observe(
        "in-pieces",
        inPieces.effect.text === effect.text &&
          inPieces.effect.producer === effect.producer,
      );
    }
  };
}

class ChangesTheText extends FlowControl<number> {
  public override enqueue(key: number, text: string): FlowStep<number>[] {
    return super.enqueue(key, text.replaceAll("a", "?"));
  }
}

class IgnoresTheScreen extends FlowControl<number> {
  public override screenWaiting(): FlowStep<number>[] {
    return [];
  }
}

class NeverReleases extends FlowControl<number> {
  public override finish(key: number): FlowStep<number>[] {
    return super.finish(key).map((step) => ({ ...step, released: false }));
  }
}

class LosesShortPieces extends FlowControl<number> {
  public override enqueue(key: number, text: string): FlowStep<number>[] {
    return text.length === 1 ? [] : super.enqueue(key, text);
  }
}

class PausesTheNextTerminal extends FlowControl<number> {
  public override show(key: number): FlowStep<number>[] {
    const next = (key + 1) % TERMINALS;
    return [...super.show(key), ...super.screenWaiting(next, 200_000)];
  }
}

function statesOf(history: History): string[] {
  const terminals = Array.from({ length: TERMINALS }, freshTerminal);
  const states = new Set<string>(history.length === 0 ? ["nothing"] : []);
  for (const action of history) {
    const state = terminals[action.terminal] ?? freshTerminal();
    if (state.gone) states.add("called after its end");
    const wasDrained = state.drained;
    const effect = applyTo(state, action);
    if (state.waiting !== "") states.add("output waits");
    if (effect.producer !== null) states.add(effect.producer);
    if (state.ended && !state.drained) states.add("ended with output waiting");
    if (state.drained && !state.shown) states.add("ended while hidden");
    if (effect.released && wasDrained) states.add("released after its end");
    states.add(state.shown ? "shown" : "hidden");
  }
  return [...states];
}

function realFlow(): Flow {
  return new FlowControl<number>();
}

const ORACLE: Oracle<History> = {
  name: "terminal flow control",
  owns: ["packages/core/src/libs/process/flow-control.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    text: "output-goes-out-whole-and-in-order",
    producer: "the-program-is-paused-by-what-waits",
    end: "the-end-follows-the-last-output",
    others: "terminals-do-not-touch-each-other",
    "in-pieces": "pieces-do-not-matter",
  },
  histories,
  constructed: {
    "nothing at all": [],
    "a program that ends with output waiting, read to the end": [
      { kind: "print", terminal: 0, unit: "a", count: 240_000, cut: 7 },
      { kind: "finish", terminal: 0 },
      { kind: "read", terminal: 0, share: 1 },
      { kind: "read", terminal: 0, share: 1 },
      { kind: "print", terminal: 0, unit: "a", count: 1, cut: 0 },
    ],
    "a pair across the end of the window": [
      {
        kind: "print",
        terminal: 0,
        unit: `d${PAIR}`,
        count: 131_073,
        cut: 2,
      },
      { kind: "print", terminal: 0, unit: PAIR, count: 9, cut: 1 },
      { kind: "read", terminal: 0, share: 1 },
    ],
    "a whole window again once shown again": [
      { kind: "print", terminal: 0, unit: "a", count: 131_072, cut: 1 },
      { kind: "show", terminal: 0 },
      { kind: "print", terminal: 0, unit: "bc", count: 131_072, cut: 1 },
    ],
    "a program that ends while hidden": [
      { kind: "hide", terminal: 1 },
      { kind: "finish", terminal: 1 },
      { kind: "show", terminal: 1 },
    ],
  },
  model,
  driver: driverWith(realFlow),
  reach: {
    states: [
      "nothing",
      "output waits",
      "pause",
      "resume",
      "ended with output waiting",
      "ended while hidden",
      "released after its end",
      "called after its end",
      "shown",
      "hidden",
    ],
    classify: statesOf,
  },
  calibrations: [
    {
      name: "that changes the text it sends",
      laws: ["output-goes-out-whole-and-in-order"],
      driver: driverWith(() => new ChangesTheText()),
    },
    {
      name: "that ignores the screen",
      laws: ["the-program-is-paused-by-what-waits"],
      driver: driverWith(() => new IgnoresTheScreen()),
    },
    {
      name: "that never releases at the end",
      laws: ["the-end-follows-the-last-output"],
      driver: driverWith(() => new NeverReleases()),
    },
    {
      name: "that loses short pieces",
      laws: ["pieces-do-not-matter"],
      driver: driverWith(realFlow, () => new LosesShortPieces()),
    },
    {
      name: "that pauses the next terminal",
      laws: ["terminals-do-not-touch-each-other"],
      driver: driverWith(() => new PausesTheNextTerminal()),
    },
  ],
};

oracleSuite(ORACLE, { runs: 200 });

const WINDOW = FLOW_LIMITS.inFlightPerTerminal;

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "three shown terminals": null },
  actions: {
    "print 1": { kind: "print", terminal: 0, unit: "a", count: 1, cut: 1 },
    "print a pair": {
      kind: "print",
      terminal: 0,
      unit: PAIR,
      count: 2,
      cut: 0,
    },
    "print a pair across the window": {
      kind: "print",
      terminal: 0,
      unit: `d${PAIR}`,
      count: WINDOW + 1,
      cut: 2,
    },
    "print until one more pauses": {
      kind: "print",
      terminal: 0,
      unit: "bc",
      count: WINDOW + FLOW_LIMITS.pauseAbove,
      cut: 7,
    },
    "the screen caught up": { kind: "screen", terminal: 0, waiting: 0 },
    "the screen waits under the resume": {
      kind: "screen",
      terminal: 0,
      waiting: FLOW_LIMITS.resumeBelow - 1,
    },
    "the screen waits at the resume": {
      kind: "screen",
      terminal: 0,
      waiting: FLOW_LIMITS.resumeBelow,
    },
    "the screen waits at the pause": {
      kind: "screen",
      terminal: 0,
      waiting: FLOW_LIMITS.pauseAbove,
    },
    "the screen waits past the pause": {
      kind: "screen",
      terminal: 0,
      waiting: FLOW_LIMITS.pauseAbove + 1,
    },
    "read a part": { kind: "read", terminal: 0, share: 0.3 },
    "read all": { kind: "read", terminal: 0, share: 1 },
    hide: { kind: "hide", terminal: 0 },
    show: { kind: "show", terminal: 0 },
    finish: { kind: "finish", terminal: 0 },
    "close the port": { kind: "closePort", terminal: 0 },
    attach: { kind: "attach", terminal: 0 },
    "print past the window of another": {
      kind: "print",
      terminal: 1,
      unit: "a",
      count: WINDOW + FLOW_LIMITS.pauseAbove + 1,
      cut: 1,
    },
    "read another": { kind: "read", terminal: 1, share: 1 },
  },
  history: ({ actions }) => actions,
  admissible: null,
  state: null,
});
