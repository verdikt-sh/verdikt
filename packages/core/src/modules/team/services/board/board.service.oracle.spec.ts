import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { ServerService } from "@repo/core/modules/server/server.service";
import type {
  BoardChange,
  BoardMember,
  BoardViewer,
  Card,
} from "@repo/core/modules/team/domain/board/board.types";
import type {
  BoardCardsQuery,
  BoardPort,
} from "@repo/core/modules/team/services/board/board.port";
import {
  BOARD_BATCH,
  BoardService,
} from "@repo/core/modules/team/services/board/board.service";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "save"; card: number; title: number }
  | { kind: "remove"; card: number }
  | { kind: "fill"; title: number }
  | { kind: "rename"; name: number }
  | { kind: "organisation"; org: number | null }
  | { kind: "catch-up" }
  | { kind: "cut" }
  | { kind: "relaunch" };

type History = Action[];

const CARDS = 4;
const FILLED = BOARD_BATCH + 20;
const RUNS = 150;
const AT = new Date("2026-11-01T10:00:00.000Z");
const LAUNCH_MS = 60_000;

const LAWS: Law[] = [
  {
    id: "a-reader-holds-the-board",
    statement:
      "a reader that applies each change after the version it holds ends with the members and the cards the board has, whatever changed, whichever organisation is shown and wherever its last stream stopped",
    authority:
      'team GLOSSARY: "TeamService.watchBoard streams its changes after a version: only the Cards that changed [...], a card gone as removed", "sends the whole board again [...] when the Member directory changes, when this device joins another organisation or leaves it, and to a version it did not hand out since it launched"',
  },
  {
    id: "sends-only-what-changed",
    statement:
      "a change on the same organisation sends each changed card once, in its last state, and no member; a whole board comes with its members, first; nothing at all is sent when nothing changed",
    authority:
      'team GLOSSARY: "only the Cards that changed", "the whole board again, members first", "the members come only with a whole board"; stored-board.service.spec.ts "hands a slow reader each card once, in its last state"',
  },
  {
    id: "batches-move-the-cursor-last",
    statement:
      "a message holds 500 cards at most, and only the last one of a catch-up moves the version, so a reader that stops in the middle gets the rest again",
    authority:
      'team GLOSSARY: "in batches of 500 at most", "its batches but the last carry the version 0, so a reader that stops in the middle gets the whole board again"; stored-board.service.spec.ts "only the last one moves the cursor"',
  },
];

const LIMITS =
  "The cards come from a source in memory: what a card counts, and who has cards, belong to the board contract and the card rule. A change that comes while a message is being read is not generated.";

const card = fc.nat(CARDS - 1);
const title = fc.nat(3);

const histories: fc.Arbitrary<History> = fc.array(
  fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({ kind: fc.constant("save" as const), card, title }),
    },
    {
      weight: 2,
      arbitrary: fc.record({ kind: fc.constant("remove" as const), card }),
    },
    fc.record({ kind: fc.constant("fill" as const), title }),
    fc.record({
      kind: fc.constant("rename" as const),
      name: fc.nat(3),
    }),
    fc.record({
      kind: fc.constant("organisation" as const),
      org: fc.constantFrom(null, 0, 1),
    }),
    {
      weight: 4,
      arbitrary: fc.record({ kind: fc.constant("catch-up" as const) }),
    },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("cut" as const) }) },
    fc.record({ kind: fc.constant("relaunch" as const) }),
  ),
  { maxLength: 14, size: "max" },
);

class World implements BoardPort {
  public org: number | null = 0;
  public name = 0;
  readonly #cards = [new Map<string, string>(), new Map<string, string>()];

  public get titles(): Map<string, string> {
    return (this.org === null ? undefined : this.#cards[this.org]) ?? new Map();
  }

  public get membership(): BoardViewer | null {
    return this.org === null
      ? null
      : { orgId: `org-${String(this.org)}`, memberId: "me" };
  }

  public shownMembers(): BoardMember[] {
    return this.org === null
      ? []
      : [{ id: "me", name: `name-${String(this.name)}`, you: true }];
  }

  public members(): Promise<BoardMember[]> {
    return Promise.resolve(this.shownMembers());
  }

  public cards({ taskIds }: BoardCardsQuery): Promise<Card[]> {
    return Promise.resolve(
      [...this.titles]
        .filter(([taskId]) => taskIds === null || taskIds.includes(taskId))
        .map(([taskId, text]) => ({
          taskId,
          memberId: "me",
          title: text,
          documents: {
            count: 0,
            awayBytes: 0,
            isLoading: false,
            keptUntil: null,
            isPinned: false,
          },
          openComments: 0,
          changedAt: AT,
          activity: null,
        })),
    );
  }

  public task(): Promise<null> {
    return Promise.resolve(null);
  }

  public apply(action: Action): string[] | "resend" | "viewer" | null {
    switch (action.kind) {
      case "save":
        if (this.org === null) return null;
        this.titles.set(
          `card-${String(action.card)}`,
          `title-${String(action.title)}`,
        );
        return [`card-${String(action.card)}`];
      case "remove":
        return this.titles.delete(`card-${String(action.card)}`)
          ? [`card-${String(action.card)}`]
          : null;
      case "fill": {
        if (this.org === null) return null;
        const ids = Array.from(
          { length: FILLED },
          (_, index) => `filled-${String(index)}`,
        );
        for (const id of ids) {
          this.titles.set(id, `title-${String(action.title)}`);
        }
        return ids;
      }
      case "rename":
        this.name = action.name;
        return "resend";
      case "organisation":
        this.org = action.org;
        return "viewer";
      case "catch-up":
      case "cut":
      case "relaunch":
        break;
    }
    return null;
  }
}

function boardOf(world: World): { members: BoardMember[]; cards: string[] } {
  return {
    members: world.shownMembers(),
    cards: [...world.titles]
      .map(([id, text]) => `${id}=${text}`)
      .toSorted((left, right) => (left < right ? -1 : 1)),
  };
}

interface Sent {
  whole: boolean;
  cards: number;
  removed: number;
  messages: number;
  largest: number;
  movedEarly: boolean;
}

const NOTHING_SENT: Sent = {
  whole: false,
  cards: 0,
  removed: 0,
  messages: 0,
  largest: 0,
  movedEarly: false,
};

interface Simulation {
  observations: Observation[];
  states: string[];
}

function simulate(history: History): Simulation {
  const world = new World();
  const observations: Observation[] = [];
  const states: string[] = [];
  const changed = new Set<string>();
  let whole = true;
  for (const action of history) {
    if (action.kind === "relaunch") {
      whole = true;
      states.push("read after a relaunch");
      continue;
    }
    if (action.kind !== "catch-up" && action.kind !== "cut") {
      const before = world.org;
      const effect = world.apply(action);
      if (effect === "resend") whole = true;
      else if (effect === "viewer") whole ||= before !== world.org;
      else for (const id of effect ?? []) changed.add(id);
      continue;
    }
    const asked = whole ? [...world.titles.keys()] : [...changed];
    const held = asked.filter((id) => world.titles.has(id));
    const messages = Math.max(1, Math.ceil(asked.length / BOARD_BATCH));
    const cut = action.kind === "cut" && messages > 1;
    const sent: Sent =
      !whole && changed.size === 0
        ? NOTHING_SENT
        : {
            whole,
            cards: held.length,
            removed: asked.length - held.length,
            messages,
            largest: Math.min(asked.length, BOARD_BATCH),
            movedEarly: false,
          };
    if (cut) {
      states.push("stopped in the middle");
      observations.push({ checkpoint: "cut", value: false });
      continue;
    }
    if (whole) {
      states.push(world.org === null ? "emptied the board" : "sent it whole");
    } else {
      states.push(changed.size === 0 ? "sent nothing" : "sent the changes");
    }
    if (messages > 1) states.push("sent several messages");
    if (sent.removed > 0) states.push("sent a card gone");
    observations.push(
      { checkpoint: "sent", value: sent },
      { checkpoint: "board", value: boardOf(world) },
    );
    whole = false;
    changed.clear();
  }
  return { observations, states };
}

type Serve = (world: World, clock: ClockService) => BoardService;

const serve: Serve = (world, clock) => {
  const server: Pick<ServerService, "shownOrganisation" | "membership"> = {
    shownOrganisation: () => Promise.resolve(world.membership?.orgId ?? null),
    membership: () => {
      const viewer = world.membership;
      return Promise.resolve(
        viewer === null
          ? null
          : {
              organisationId: viewer.orgId,
              organisation: viewer.orgId,
              memberId: viewer.memberId,
              role: "member",
            },
      );
    },
  };
  return new BoardService(world, null, server as ServerService, clock);
};

class Reader {
  public cursor = 0;
  #members: BoardMember[] = [];
  readonly #cards = new Map<string, string>();

  public take(change: BoardChange): void {
    if (change.members !== null) {
      this.#members = change.members;
      this.#cards.clear();
    }
    for (const { taskId, title: text } of change.cards) {
      this.#cards.set(taskId, text);
    }
    for (const taskId of change.removed) this.#cards.delete(taskId);
    this.cursor = change.next;
  }

  public get board(): { members: BoardMember[]; cards: string[] } {
    return {
      members: this.#members,
      cards: [...this.#cards]
        .map(([id, text]) => `${id}=${text}`)
        .toSorted((left, right) => (left < right ? -1 : 1)),
    };
  }
}

function turn(): Promise<null> {
  return new Promise((resolve) => {
    setImmediate(() => {
      resolve(null);
    });
  });
}

async function read(
  { service, reader }: { service: BoardService; reader: Reader },
  cut: boolean,
): Promise<{ sent: Sent; finished: boolean }> {
  const left = new AbortController();
  const stream = service.watch(
    { after: reader.cursor },
    { signal: left.signal },
  );
  const started = reader.cursor;
  const sent = { ...NOTHING_SENT };
  const cursors: number[] = [];
  for (;;) {
    const next = stream.next();
    const step = await Promise.race([next, turn()]);
    if (step === null || step.done === true) {
      left.abort();
      await next;
      break;
    }
    const change = step.value;
    reader.take(change);
    cursors.push(change.next);
    sent.whole ||= change.members !== null;
    sent.cards += change.cards.length;
    sent.removed += change.removed.length;
    sent.messages += 1;
    sent.largest = Math.max(
      sent.largest,
      change.cards.length + change.removed.length,
    );
    if (cut && change.cards.length + change.removed.length === BOARD_BATCH) {
      left.abort();
      await stream.return(undefined);
      return { sent, finished: false };
    }
  }
  const early = sent.whole ? 0 : started;
  sent.movedEarly = cursors.slice(0, -1).some((cursor) => cursor !== early);
  return { sent, finished: true };
}

function driverWith(start: Serve): Driver<History> {
  return async (history, observe) => {
    const world = new World();
    const fake = new FakeClockAdapter();
    const clock = new ClockService(fake);
    const reader = new Reader();
    let service = start(world, clock);
    for (const action of history) {
      if (action.kind === "relaunch") {
        fake.advance(LAUNCH_MS);
        service = start(world, clock);
        continue;
      }
      if (action.kind === "catch-up" || action.kind === "cut") {
        const { sent, finished } = await read(
          { service, reader },
          action.kind === "cut",
        );
        if (finished) {
          observe("sent", sent);
          observe("board", reader.board);
        } else {
          observe("cut", sent.movedEarly);
        }
        continue;
      }
      const effect = world.apply(action);
      if (effect === "resend") service.resend();
      else if (effect === "viewer") await service.checkViewer();
      else if (effect !== null) service.edited(effect);
    }
  };
}

class ForgetsTheGone extends BoardService {
  public override edited(taskIds: Iterable<string>): void {
    super.edited([...taskIds].slice(1));
  }
}

const ORACLE: Oracle<History> = {
  name: "board versions",
  owns: ["packages/core/src/modules/team/services/board/board.service.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    sent: "sends-only-what-changed",
    board: "a-reader-holds-the-board",
    cut: "batches-move-the-cursor-last",
  },
  histories,
  constructed: {
    "a card gone, then another organisation, then none": [
      { kind: "save", card: 0, title: 0 },
      { kind: "catch-up" },
      { kind: "remove", card: 0 },
      { kind: "catch-up" },
      { kind: "organisation", org: 1 },
      { kind: "save", card: 1, title: 0 },
      { kind: "catch-up" },
      { kind: "organisation", org: null },
      { kind: "catch-up" },
      { kind: "catch-up" },
    ],
    "a long catch-up cut in the middle, then finished": [
      { kind: "catch-up" },
      { kind: "fill", title: 0 },
      { kind: "cut" },
      { kind: "fill", title: 1 },
      { kind: "catch-up" },
      { kind: "relaunch" },
      { kind: "cut" },
      { kind: "catch-up" },
    ],
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(serve),
  reach: {
    states: [
      "sent it whole",
      "sent the changes",
      "sent nothing",
      "sent a card gone",
      "sent several messages",
      "stopped in the middle",
      "emptied the board",
      "read after a relaunch",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a board that forgets the first card of a change",
      laws: ["sends-only-what-changed", "a-reader-holds-the-board"],
      driver: driverWith((world, clock) => {
        const service = serve(world, clock);
        Object.setPrototypeOf(service, ForgetsTheGone.prototype);
        return service;
      }),
    },
  ],
};

oracleSuite(ORACLE, { runs: RUNS });

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "an empty board": null },
  actions: {
    "save a card": { kind: "save", card: 0, title: 0 },
    "save it again": { kind: "save", card: 0, title: 1 },
    "save another": { kind: "save", card: 1, title: 0 },
    "remove a card": { kind: "remove", card: 0 },
    "save more than a batch": { kind: "fill", title: 0 },
    "rename a member": { kind: "rename", name: 1 },
    "show no organisation": { kind: "organisation", org: null },
    "show the first organisation": { kind: "organisation", org: 0 },
    "show another organisation": { kind: "organisation", org: 1 },
    "catch up": { kind: "catch-up" },
    "stop in the middle": { kind: "cut" },
    relaunch: { kind: "relaunch" },
  },
  history: ({ actions }) => [...actions],
  admissible: null,
  state: null,
});
