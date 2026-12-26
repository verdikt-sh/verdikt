import {
  NotifiedCommentCursorAggregate,
  type StartNotifiedCommentCursorInput,
} from "@repo/core/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate";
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

type Action =
  | { kind: "advance"; seq: number; at: number }
  | { kind: "isPast"; seq: number };

interface History {
  seq: number;
  at: number;
  actions: Action[];
}

const LAWS: Law[] = [
  {
    id: "starts-where-the-server-reached",
    statement:
      "a cursor starts at the number the first pull reached, under its organisation's id, created and last changed then",
    authority:
      'ADR-0154: "The first pull of an organisation only sets the cursor to the highest number it reached"; notification GLOSSARY "Notified comment cursor": "one per organisation"; notified-comment-cursor.aggregate.spec "starts at the synced change the device reached, under the organisation\'s id"',
  },
  {
    id: "tells-only-what-is-past",
    statement:
      "a comment is past the cursor exactly when its number is above the cursor's, so the number the cursor holds is already taken into account",
    authority:
      'ADR-0154: "Every later pull tells only the comments past the cursor"; notification GLOSSARY "Notified comment cursor": "The highest number [...] this device already took into account"; notified-comment-cursor.aggregate.spec "counts only a change past it as not notified yet"',
  },
  {
    id: "never-goes-back",
    statement:
      "advancing moves the cursor to a higher number and records when; a number at or below it leaves the cursor and its last change as they were",
    authority:
      'ADR-0154: "The cursor never goes back"; notification GLOSSARY "Notified comment cursor": "which only moves forward"; notified-comment-cursor.aggregate.spec "moves forward and never back"',
  },
];

const LIMITS =
  "Numbers are the server's, whole and not negative, drawn close together so equal numbers come often. The notified comments it knows are held by the oracle of the comment notification service (ADR-0248). Persistence, that service and the entity base's equals are out of reach.";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const MAX_SEQ = 30;
const MAX_ACTIONS = 16;
const LATEST = 2_000_000;

const number = fc.nat(MAX_SEQ);
const instant = fc.integer({ min: 0, max: LATEST });

const histories: fc.Arbitrary<History> = fc.record({
  seq: number,
  at: instant,
  actions: fc.array(
    fc.oneof(
      fc.record({
        kind: fc.constant("advance" as const),
        seq: number,
        at: instant,
      }),
      fc.record({ kind: fc.constant("isPast" as const), seq: number }),
    ),
    { maxLength: MAX_ACTIONS },
  ),
});

interface Simulation {
  observations: Observation[];
  states: string[];
  cursor: { seq: number; updatedAt: number };
}

function simulate(history: History): Simulation {
  const observations: Observation[] = [];
  const states: string[] = [];
  const observe = (checkpoint: string, value: unknown): void => {
    observations.push({ checkpoint, value });
  };
  const cursor = { seq: history.seq, updatedAt: history.at };
  const recordOf = (): object => ({
    id: ORG,
    orgId: ORG,
    seq: cursor.seq,
    createdAt: history.at,
    updatedAt: cursor.updatedAt,
  });
  let moves = 0;
  observe("started", recordOf());
  for (const action of history.actions) {
    if (action.kind === "isPast") {
      const past = action.seq > cursor.seq;
      if (past) states.push("asked about a comment past it");
      else if (action.seq === cursor.seq) states.push("asked about its own");
      else states.push("asked about a comment before it");
      observe("isPast", past);
      continue;
    }
    if (action.seq > cursor.seq) {
      cursor.seq = action.seq;
      cursor.updatedAt = action.at;
      moves += 1;
      states.push(moves > 1 ? "moved forward again" : "moved forward");
    } else {
      states.push(
        action.seq === cursor.seq
          ? "stayed at the same number"
          : "refused a move back",
      );
    }
    observe("advance", recordOf());
  }
  return { observations, states, cursor };
}

type Start = (
  input: StartNotifiedCommentCursorInput,
) => NotifiedCommentCursorAggregate;

function driverWith(start: Start): Driver<History> {
  return (history, observe) => {
    const cursor = start({
      orgId: ORG,
      seq: history.seq,
      at: new Date(history.at),
    });
    const recordOf = (): object => ({
      id: cursor.id,
      orgId: cursor.orgId,
      seq: cursor.seq,
      createdAt: cursor.createdAt.getTime(),
      updatedAt: cursor.updatedAt.getTime(),
    });
    observe("started", recordOf());
    for (const action of history.actions) {
      if (action.kind === "isPast") {
        observe("isPast", cursor.isPast(action.seq));
        continue;
      }
      cursor.advance(action.seq, new Date(action.at));
      observe("advance", recordOf());
    }
  };
}

class CountsItsOwnAsPast extends NotifiedCommentCursorAggregate {
  public override isPast(seq: number): boolean {
    return seq >= this.seq;
  }
}

class GoesBack extends NotifiedCommentCursorAggregate {
  public override advance(seq: number, at: Date): void {
    this.props.seq = seq;
    this.touch(at);
  }
}

class TouchesOnEveryPull extends NotifiedCommentCursorAggregate {
  public override advance(seq: number, at: Date): void {
    super.advance(seq, at);
    this.touch(at);
  }
}

function startAs(
  Cursor:
    | typeof CountsItsOwnAsPast
    | typeof GoesBack
    | typeof TouchesOnEveryPull,
): Start {
  return ({ orgId, seq, at }) =>
    new Cursor({
      id: orgId,
      props: { seq, notified: new Set() },
      createdAt: at,
      updatedAt: at,
    });
}

const ORACLE: Oracle<History> = {
  name: "notified comment cursor",
  owns: [
    "packages/core/src/modules/notification/domain/notified-comment-cursor/notified-comment-cursor.aggregate.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    started: "starts-where-the-server-reached",
    isPast: "tells-only-what-is-past",
    advance: "never-goes-back",
  },
  histories,
  constructed: {
    "a replayed page, then an older head": {
      seq: 40,
      at: 0,
      actions: [
        { kind: "isPast", seq: 40 },
        { kind: "advance", seq: 40, at: 10 },
        { kind: "advance", seq: 45, at: 20 },
        { kind: "advance", seq: 12, at: 30 },
        { kind: "isPast", seq: 45 },
        { kind: "isPast", seq: 46 },
        { kind: "advance", seq: 46, at: 40 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((input) => NotifiedCommentCursorAggregate.start(input)),
  reach: {
    states: [
      "moved forward",
      "moved forward again",
      "stayed at the same number",
      "refused a move back",
      "asked about a comment before it",
      "asked about its own",
      "asked about a comment past it",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a cursor that counts its own number as past",
      laws: ["tells-only-what-is-past"],
      driver: driverWith(startAs(CountsItsOwnAsPast)),
    },
    {
      name: "a cursor that goes back",
      laws: ["never-goes-back"],
      driver: driverWith(startAs(GoesBack)),
    },
    {
      name: "a cursor touched by every pull",
      laws: ["never-goes-back"],
      driver: driverWith(startAs(TouchesOnEveryPull)),
    },
  ],
};

oracleSuite(ORACLE);

type Untimed<A> = A extends { at: number } ? Omit<A, "at"> : A;

const FIRST_INSTANT = 1_000_000;

function isInstant(value: number): boolean {
  return value >= FIRST_INSTANT;
}

exhaustiveSuite<History, number, Untimed<Action>>(ORACLE, {
  starts: { "at 0": 0, "at 5": 5 },
  actions: {
    "advance to 0": { kind: "advance", seq: 0 },
    "advance to 1": { kind: "advance", seq: 1 },
    "advance to 4": { kind: "advance", seq: 4 },
    "advance to 5": { kind: "advance", seq: 5 },
    "advance to 6": { kind: "advance", seq: 6 },
    "advance to 9": { kind: "advance", seq: 9 },
    "ask about 0": { kind: "isPast", seq: 0 },
    "ask about 1": { kind: "isPast", seq: 1 },
    "ask about 4": { kind: "isPast", seq: 4 },
    "ask about 5": { kind: "isPast", seq: 5 },
    "ask about 6": { kind: "isPast", seq: 6 },
    "ask about 9": { kind: "isPast", seq: 9 },
    "ask about 10": { kind: "isPast", seq: 10 },
  },
  history: ({ start, actions }) => ({
    seq: start,
    at: FIRST_INSTANT,
    actions: actions.map((untimed, index) => ({
      ...untimed,
      at: FIRST_INSTANT + index + 1,
    })),
  }),
  admissible: null,
  state: {
    model: (history) => ranked(simulate(history).cursor, isInstant),
    observed: (trace) =>
      ranked(
        trace.findLast(({ checkpoint }) => checkpoint !== "isPast")?.value,
        isInstant,
      ),
  },
});
