import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type MoveCheck,
  MoveChecksDomainService,
} from "@repo/core/modules/storage-move/domain/services/move-checks/move-checks.domain-service";
import {
  ServerDeletionDomainService,
  type ServerRule,
} from "@repo/core/modules/storage-move/domain/services/server-deletion/server-deletion.domain-service";
import {
  MOVE_DELAY_MS,
  type StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type {
  MoveReason,
  ProofOutcome,
  StandingFacts,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { StorageMoveMapper } from "@repo/core/modules/storage-move/mappers/storage-move.mapper";
import type {
  ItemFacts,
  MovableKind,
  TakeAwayInput,
} from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";
import { StorageMoveStepService } from "@repo/core/modules/storage-move/services/storage-move-step/storage-move-step.service";
import {
  dispatch,
  type Driver,
  type Handlers,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

const DAY_MS = 86_400_000;
const START = Date.parse("2026-03-01T00:00:00.000Z");
const ITEM = {
  kind: "conversations" as const,
  itemId: "session",
  orgId: "org",
  taskId: "task",
  name: "Fix the login",
  bytes: 10,
};

interface Policy {
  keep: boolean;
  afterArchiveDays: number | null;
  maxAgeDays: number | null;
  deletesWhenFull: boolean;
}

const KEEPS_ALL: Policy = {
  keep: true,
  afterArchiveDays: null,
  maxAgeDays: null,
  deletesWhenFull: false,
};

const POLICIES: readonly Policy[] = [
  KEEPS_ALL,
  { ...KEEPS_ALL, deletesWhenFull: true },
  { ...KEEPS_ALL, afterArchiveDays: 10 },
  { ...KEEPS_ALL, afterArchiveDays: 30 },
  { ...KEEPS_ALL, afterArchiveDays: 60, deletesWhenFull: true },
  { ...KEEPS_ALL, maxAgeDays: 90 },
  { ...KEEPS_ALL, keep: false },
];

type SendFault = "none" | "kept-nothing" | "rest-missing" | "rest-refused";

type Action =
  | { kind: "wait"; days: number }
  | { kind: "write" }
  | { kind: "send"; fault: SendFault }
  | { kind: "archive"; isStillRunning: boolean }
  | { kind: "stop" }
  | { kind: "restore the task" }
  | { kind: "cut or join the network" }
  | { kind: "turn sending off or on" }
  | { kind: "prune the server" }
  | { kind: "change the policy"; policy: number }
  | { kind: "fill or empty the server" }
  | { kind: "restore the server"; daysBack: number }
  | { kind: "lose the bytes on the server" }
  | { kind: "set the clock"; days: number }
  | { kind: "bring back" }
  | {
      kind: "move";
      crashAt: number | null;
      isPowerCut: boolean;
      writesDuring: boolean;
    };

interface History {
  isPersonal: boolean;
  agentContinues: boolean;
  policy: number;
  actions: readonly Action[];
}

interface Server {
  copy: number;
  main: number;
  side: number;
  hasBytes: boolean;
  isHoled: boolean;
  sentAt: number;
  policy: Policy;
  told: number;
  next: { policy: Policy; at: number; told: number } | null;
  isFull: boolean;
  quietUntil: number;
}

interface LeftWith {
  at: number;
  policies: Policy[];
  isKept: boolean;
}

class Crash extends Error {}

function refused(reason: MoveReason): Promise<ProofOutcome> {
  return Promise.resolve({ kind: "refused", reason });
}

const DELETIONS = new ServerDeletionDomainService();

function same(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

function ruleOf({
  keep,
  afterArchiveDays,
  maxAgeDays,
  deletesWhenFull,
}: Policy) {
  return {
    keep,
    afterArchiveDays,
    maxAgeDays,
    whenFull: deletesWhenFull ? ("delete" as const) : ("stop" as const),
  };
}

interface Broken {
  checksLeftOut?: readonly MoveReason[];
  trustsWhatWasAcknowledged?: boolean;
  forgetsTheRest?: boolean;
  takesAwayWithoutLooking?: boolean;
  deletesBeforeItIsWritten?: boolean;
  ignoresRollbacks?: boolean;
  waits?: number;
  neverProvesAgain?: boolean;
  forgetsWhatIsAside?: boolean;
  saysItIsHereWithoutLooking?: boolean;
  doesNotWaitForTheDisk?: boolean;
}

class ChecksWithout extends MoveChecksDomainService {
  public constructor(private readonly leftOut: readonly MoveReason[]) {
    super();
  }

  protected override standingChecks(): readonly MoveCheck<StandingFacts>[] {
    return super
      .standingChecks()
      .filter(({ reason }) => !this.leftOut.includes(reason));
  }
}

class World implements MovableKind {
  public readonly kind = "conversations";

  public now = START;
  public skew = 0;
  public archivedAt: number | null = null;
  public isRunning = true;
  public sends = true;
  public isUp = true;
  public main = 1;
  public side = 1;
  public place: "aside" | "away" | "here" = "here";
  public acknowledged = 0;
  public left: LeftWith | null = null;
  public rolledBackAt: number | null = null;
  public leavesLeft: number | null = null;
  public isDeletedByARuleShown = false;
  public backups: Server[] = [];
  public server: Server;
  public row: ReturnType<StorageMoveMapper["toPersistence"]> | null = null;
  public laws = {
    kept: true,
    remembered: true,
    closed: true,
    "able to go on": true,
    "waited seven days": true,
    "not about to be deleted": true,
    allowed: true,
  };

  private readonly mapper = new StorageMoveMapper();
  private readonly step: StorageMoveStepService;
  private onDisk: typeof this.row = null;
  private firstProvedAt: { contents: string; at: number } | null = null;
  private writesDuring = false;

  public constructor(
    private readonly history: History,
    private readonly broken: Broken,
  ) {
    this.server = {
      copy: 0,
      main: 0,
      side: 0,
      hasBytes: false,
      isHoled: false,
      sentAt: START,
      policy: POLICIES[history.policy] ?? KEEPS_ALL,
      told: START,
      next: null,
      isFull: false,
      quietUntil: START,
    };
    this.step = new StorageMoveStepService(
      {
        save: (moves) => this.save(moves),
        saveDurably: async (move) => {
          await this.save(move, {
            isDurable: broken.doesNotWaitForTheDisk !== true,
          });
        },
      },
      { keep: () => Promise.resolve(), of: () => Promise.resolve([]) },
      new ChecksWithout(broken.checksLeftOut ?? []),
      new ClockService({
        now: () => new Date(this.clock),
        elapsed: () => this.clock,
        timeZone: () => "UTC",
        timer: () => ({ cancel: () => undefined }),
      }),
    );
  }

  public get clock(): number {
    return this.now + this.skew;
  }

  private effect(): void {
    if (this.leavesLeft === null) {
      return;
    }
    if (this.leavesLeft === 0) {
      this.leavesLeft = null;
      throw new Crash();
    }
    this.leavesLeft -= 1;
  }

  private save(
    moves: StorageMoveAggregate | readonly StorageMoveAggregate[],
    { isDurable = false }: { isDurable?: boolean } = {},
  ): Promise<void> {
    this.effect();
    for (const move of [moves].flat()) {
      this.row = this.mapper.toPersistence(move);
      if (move.isMoved && this.left === null) {
        this.goneAway();
      }
    }
    if (isDurable) {
      this.onDisk = this.row;
    }
    this.effect();
    return Promise.resolve();
  }

  public facts(): Promise<ItemFacts> {
    const { next, policy, isFull, sentAt } = this.server;
    const rule: ServerRule =
      next === null
        ? { ...ruleOf(policy), pending: null }
        : {
            ...ruleOf(next.policy),
            pending: {
              effectiveAt: new Date(next.at).toISOString(),
              replaces: ruleOf(policy),
            },
          };
    const { isKept, at } = DELETIONS.of([rule], {
      sentAt,
      archivedAt: this.archivedAt ?? this.now,
      now: this.now,
      isRunningOut: isFull,
    });
    return Promise.resolve({
      isArchived: this.archivedAt !== null,
      isRunning: this.isRunning,
      isPersonal: this.history.isPersonal,
      agentContinues: this.history.agentContinues,
      sends: this.sends,
      sendsRest: true,
      isReachable: this.isUp,
      isKeptByServer: isKept,
      serverDeletesAt: at,
      now: new Date(this.now),
    });
  }

  public prove(): Promise<ProofOutcome> {
    const { hasBytes, main, side, copy } = this.server;
    const contents = `${String(this.main)}/${String(this.side)}`;
    if (this.broken.neverProvesAgain === true && this.row !== null) {
      const { proof } = this.mapper.toDomain(this.row);
      if (proof !== null) {
        return Promise.resolve({ kind: "proven", proof, files: [] });
      }
    }
    if (!this.isUp) {
      return refused("unreachable");
    }
    if (this.acknowledged < this.main) {
      return refused("not-sent");
    }
    if (this.broken.trustsWhatWasAcknowledged !== true) {
      if (!hasBytes || main !== this.main) {
        return refused("copy-differs");
      }
      if (this.broken.forgetsTheRest !== true && side !== this.side) {
        return refused("rest-not-sent");
      }
    }
    if (this.firstProvedAt?.contents !== contents) {
      this.firstProvedAt = { contents, at: this.now };
    }
    if (this.writesDuring) {
      this.writesDuring = false;
      this.write();
    }
    return Promise.resolve({
      kind: "proven",
      proof: {
        copyId: String(copy),
        contents,
        bytes: 10,
        files: 1,
        isMasked: false,
      },
      files: [],
    });
  }

  public readonly sending = {
    send: (_item: unknown, how: "again" | "missing") => this.send(how),
  };

  private send(how: "again" | "missing"): Promise<void> {
    if (how === "again" && this.isUp && this.sends) {
      this.newCopy();
    }
    this.sendTo("none");
    return Promise.resolve();
  }

  public async takeAway({
    proof,
    confirm,
  }: TakeAwayInput): Promise<MoveReason | null> {
    if (this.broken.deletesBeforeItIsWritten === true) {
      this.effect();
      this.place = "away";
    } else {
      this.effect();
      this.place = "aside";
    }
    this.effect();
    const contents = `${String(this.main)}/${String(this.side)}`;
    const reason =
      this.broken.takesAwayWithoutLooking !== true &&
      contents !== proof.contents
        ? "changed"
        : await confirm("removed");
    if (reason !== null) {
      this.place = "here";
      return reason;
    }
    this.effect();
    this.place = "away";
    this.effect();
    return null;
  }

  private goneAway(): void {
    const { policy, next } = this.server;
    this.left = {
      at: this.now,
      policies: next === null ? [policy] : [policy, next.policy],
      isKept: this.server.hasBytes,
    };
    const due = this.dueAt();
    this.laws.closed &&= this.archivedAt !== null && !this.isRunning;
    this.laws["able to go on"] &&= this.history.agentContinues;
    this.laws.allowed &&= this.sends && !this.history.isPersonal;
    this.laws["not about to be deleted"] &&=
      due === null || due > this.now + 30 * DAY_MS;
    this.laws["waited seven days"] &&=
      this.firstProvedAt !== null &&
      this.now - this.firstProvedAt.at >= MOVE_DELAY_MS;
  }

  private dueUnder(policy: Policy): number | null {
    const { sentAt, isFull } = this.server;
    const days = [
      policy.keep ? null : this.now,
      policy.deletesWhenFull && isFull ? this.now : null,
      policy.maxAgeDays === null ? null : sentAt + policy.maxAgeDays * DAY_MS,
      policy.afterArchiveDays === null || this.archivedAt === null
        ? null
        : this.archivedAt + policy.afterArchiveDays * DAY_MS,
    ].filter((day) => day !== null);
    return days.length === 0 ? null : Math.min(...days);
  }

  private dueAt(): number | null {
    const { policy, next } = this.server;
    const now = this.dueUnder(policy);
    const later = next === null ? null : this.dueUnder(next.policy);
    const days = [
      now === null || (next !== null && now > next.at) ? null : now,
      later === null || next === null ? null : Math.max(later, next.at),
    ].filter((day) => day !== null);
    return days.length === 0 ? null : Math.min(...days);
  }

  public putBack(): Promise<"gone" | "here"> {
    if (this.place === "aside") {
      this.effect();
      this.place = "here";
      this.effect();
    }
    const isGone =
      this.place === "away" && this.broken.saysItIsHereWithoutLooking !== true;
    return Promise.resolve(isGone ? "gone" : "here");
  }

  public finish(): Promise<void> {
    if (this.place === "aside") {
      this.effect();
      this.place = "away";
    }
    return Promise.resolve();
  }

  public write(): void {
    if (this.place === "here") {
      this.main += 1;
      this.side += this.main % 2;
    }
  }

  private newCopy(): void {
    this.server.copy += 1;
    this.server.hasBytes = false;
    this.server.isHoled = false;
    this.server.sentAt = this.now;
    this.acknowledged = 0;
  }

  public sendTo(fault: SendFault): void {
    if (
      !this.isUp ||
      !this.sends ||
      this.history.isPersonal ||
      this.place !== "here"
    ) {
      return;
    }
    const isNews = this.acknowledged < this.main;
    this.acknowledged = this.main;
    this.server.isHoled ||= isNews && fault === "kept-nothing";
    if (this.server.isHoled) {
      this.server.hasBytes = false;
      return;
    }
    if (!isNews && !this.server.hasBytes) {
      return;
    }
    this.server.main = this.main;
    this.server.hasBytes = true;
    if (fault === "none") {
      this.server.side = this.side;
    }
  }

  public prune(): void {
    const { server } = this;
    if (server.next !== null && this.now >= server.next.at) {
      server.policy = server.next.policy;
      server.told = server.next.told;
      server.next = null;
    }
    const due = this.dueUnder(server.policy);
    if (
      !server.hasBytes ||
      due === null ||
      due > this.now ||
      this.now < server.quietUntil
    ) {
      return;
    }
    server.hasBytes = false;
    if (this.left !== null) {
      const { policies } = this.left;
      this.isDeletedByARuleShown =
        policies.some((policy) => same(policy, server.policy)) ||
        this.now - server.told >= MOVE_DELAY_MS;
    }
  }

  public bringBack(): void {
    if (this.place === "away" && this.isUp && this.server.hasBytes) {
      this.place = "here";
      this.left = null;
      this.row = null;
      this.isDeletedByARuleShown = false;
    }
  }

  public async move({
    crashAt,
    isPowerCut,
    writesDuring,
  }: Extract<Action, { kind: "move" }>): Promise<void> {
    this.leavesLeft = crashAt;
    this.writesDuring = writesDuring;
    try {
      await this.moveNow();
      this.laws.kept &&= this.place !== "aside";
      this.laws.remembered &&=
        this.place !== "away" || this.row?.state === "moved";
      this.onDisk = this.row;
    } catch (error) {
      if (!(error instanceof Crash)) {
        throw error;
      }
      if (isPowerCut) {
        this.row = this.onDisk;
      }
    } finally {
      this.leavesLeft = null;
      this.writesDuring = false;
    }
  }

  private async moveNow(): Promise<void> {
    const known = this.row === null ? null : this.mapper.toDomain(this.row);
    if (known !== null && this.broken.forgetsWhatIsAside !== true) {
      await this.step.recover(this, known);
    }
    if (this.place !== "here") {
      return;
    }
    const leavesAt = known?.leavesAt ?? null;
    if (this.broken.waits !== undefined && leavesAt !== null && this.row) {
      this.row.leaves_at = new Date(
        leavesAt.getTime() - MOVE_DELAY_MS + this.broken.waits * DAY_MS,
      );
    }
    await this.step.advance(this, {
      item: ITEM,
      known: this.row === null ? null : this.mapper.toDomain(this.row),
      isAsked: () => Promise.resolve(this.archivedAt !== null),
      rolledBackAt: () =>
        Promise.resolve(
          this.rolledBackAt === null || this.broken.ignoresRollbacks === true
            ? null
            : new Date(this.rolledBackAt),
        ),
    });
  }

  public look(): void {
    if (this.place !== "away") {
      return;
    }
    const { hasBytes, main, side } = this.server;
    const isHeld = hasBytes && main === this.main && side === this.side;
    this.laws.kept &&= isHeld || this.isDeletedByARuleShown;
  }
}

const MOVE: Extract<Action, { kind: "move" }> = {
  kind: "move",
  crashAt: null,
  isPowerCut: false,
  writesDuring: false,
};

const APPLY: Handlers<Action, World, Promise<void> | void> = {
  wait: (world, { days }) => {
    for (let day = 0; day < days; day += 1) {
      world.backups.push(structuredClone(world.server));
      world.now += DAY_MS;
    }
  },
  write: (world) => {
    if (world.isRunning) {
      world.write();
    }
  },
  send: (world, { fault }) => {
    world.sendTo(fault);
  },
  archive: (world, { isStillRunning }) => {
    world.archivedAt ??= world.now;
    world.isRunning = isStillRunning;
  },
  stop: (world) => {
    world.isRunning = false;
  },
  "restore the task": async (world) => {
    if (world.place === "aside" && world.row !== null) {
      await world.move(MOVE);
    }
    if (world.place === "here") {
      world.archivedAt = null;
      world.isRunning = true;
    }
  },
  "cut or join the network": (world) => {
    world.isUp = !world.isUp;
  },
  "turn sending off or on": (world) => {
    world.sends = !world.sends;
  },
  "prune the server": (world) => {
    world.prune();
  },
  "change the policy": (world, { policy }) => {
    const next = POLICIES[policy] ?? KEEPS_ALL;
    world.server.next = same(next, world.server.policy)
      ? null
      : { policy: next, at: world.now + MOVE_DELAY_MS, told: world.now };
  },
  "fill or empty the server": (world) => {
    world.server.isFull = !world.server.isFull;
  },
  "restore the server": (world, { daysBack }) => {
    const backup = world.backups.at(-daysBack);
    if (backup !== undefined) {
      world.server = {
        ...structuredClone(backup),
        told: world.now,
        quietUntil: world.now + MOVE_DELAY_MS,
      };
      world.rolledBackAt = world.now;
    }
  },
  "lose the bytes on the server": (world) => {
    if (world.place === "here") {
      world.server.hasBytes = false;
      world.server.isHoled = true;
    }
  },
  "set the clock": (world, { days }) => {
    world.skew = days * DAY_MS;
  },
  "bring back": (world) => {
    world.bringBack();
  },
  move: (world, action) => world.move(action),
};

const LAWS_IN_ORDER = [
  "kept",
  "remembered",
  "closed",
  "able to go on",
  "waited seven days",
  "not about to be deleted",
  "allowed",
] as const;

function driverWith(broken: Broken): Driver<History> {
  return async (history, observe) => {
    const world = new World(history, broken);
    for (const action of history.actions) {
      await dispatch(APPLY, { subject: world, action });
      world.look();
      for (const law of LAWS_IN_ORDER) {
        observe(law, world.laws[law]);
      }
    }
  };
}

function model({ actions }: History): Observation[] {
  return actions.flatMap(() =>
    LAWS_IN_ORDER.map((checkpoint) => ({ checkpoint, value: true })),
  );
}

const SEND: Action = { kind: "send", fault: "none" };
const ARCHIVE: Action = { kind: "archive", isStillRunning: false };
const PRUNE: Action = { kind: "prune the server" };

function wait(days: number): Action {
  return { kind: "wait", days };
}

function change(policy: number): Action {
  return { kind: "change the policy", policy };
}

function historyOf(
  actions: readonly Action[],
  start: Partial<History> = {},
): History {
  return {
    isPersonal: false,
    agentContinues: true,
    policy: 0,
    ...start,
    actions,
  };
}

const LEAVES: readonly Action[] = [SEND, ARCHIVE, MOVE, wait(7), MOVE];

function crashed(at: number): Action {
  return { ...MOVE, crashAt: at };
}

const CONSTRUCTED: Readonly<Record<string, History>> = {
  "a session that leaves and comes back": historyOf([
    ...LEAVES,
    { kind: "bring back" },
  ]),
  "a session whose task is open": historyOf([SEND, MOVE, wait(7), MOVE]),
  "an archived session that still runs": historyOf([
    SEND,
    { kind: "archive", isStillRunning: true },
    MOVE,
    wait(7),
    MOVE,
  ]),
  "an agent that cannot go on from the server": historyOf(LEAVES, {
    agentContinues: false,
  }),
  "sending turned off after it was sent": historyOf([
    SEND,
    ARCHIVE,
    { kind: "turn sending off or on" },
    MOVE,
    wait(7),
    MOVE,
  ]),
  "a server that acknowledges and keeps nothing": historyOf([
    { kind: "send", fault: "kept-nothing" },
    ARCHIVE,
    MOVE,
    wait(7),
    MOVE,
  ]),
  "a rest that never arrived": historyOf([
    { kind: "send", fault: "rest-missing" },
    ARCHIVE,
    MOVE,
    wait(7),
    MOVE,
  ]),
  "bytes lost during the seven days": historyOf([
    SEND,
    ARCHIVE,
    MOVE,
    wait(3),
    { kind: "lose the bytes on the server" },
    wait(4),
    MOVE,
  ]),
  "a line written while it is read back": historyOf([
    SEND,
    ARCHIVE,
    MOVE,
    wait(7),
    { ...MOVE, writesDuring: true },
  ]),
  "a rule that deletes it within 30 days": historyOf(LEAVES, { policy: 3 }),
  "a server that keeps no conversation": historyOf(LEAVES, { policy: 6 }),
  "a server that is full": historyOf(
    [{ kind: "fill or empty the server" }, ...LEAVES],
    { policy: 1 },
  ),
  "a stricter rule announced during the seven days": historyOf([
    SEND,
    ARCHIVE,
    MOVE,
    wait(5),
    change(6),
    wait(2),
    MOVE,
    PRUNE,
  ]),
  "a server put back to the day before it was sent": historyOf([
    wait(1),
    SEND,
    ARCHIVE,
    MOVE,
    wait(1),
    { kind: "restore the server", daysBack: 1 },
    wait(6),
    MOVE,
    wait(7),
    MOVE,
  ]),
  "a server put back twice": historyOf([
    wait(1),
    SEND,
    ARCHIVE,
    wait(1),
    MOVE,
    wait(5),
    { kind: "restore the server", daysBack: 3 },
    wait(2),
    MOVE,
    { kind: "restore the server", daysBack: 7 },
  ]),
  ...Object.fromEntries(
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((at) => [
      `a crash at effect ${String(at)} of leaving`,
      historyOf([SEND, ARCHIVE, MOVE, wait(7), crashed(at), MOVE]),
    ]),
  ),
  ...Object.fromEntries(
    [2, 3, 4, 5, 6, 7, 8, 9, 10].map((at) => [
      `a power cut at effect ${String(at)} of leaving`,
      historyOf([
        SEND,
        ARCHIVE,
        MOVE,
        wait(7),
        { ...MOVE, crashAt: at, isPowerCut: true },
        MOVE,
      ]),
    ]),
  ),
  "a crash, then the task is restored": historyOf([
    SEND,
    ARCHIVE,
    MOVE,
    wait(7),
    crashed(5),
    { kind: "restore the task" },
    { kind: "write" },
    SEND,
  ]),
  "the clock set forward": historyOf([
    SEND,
    ARCHIVE,
    MOVE,
    { kind: "set the clock", days: 365 },
    MOVE,
  ]),
  "the clock set back": historyOf([
    SEND,
    ARCHIVE,
    MOVE,
    { kind: "set the clock", days: -365 },
    MOVE,
    wait(7),
    MOVE,
  ]),
};

const ACTIONS: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(1, 3, 7, 30).map(wait) },
  { weight: 4, arbitrary: fc.constant(SEND) },
  {
    weight: 2,
    arbitrary: fc
      .constantFrom<SendFault>("kept-nothing", "rest-missing", "rest-refused")
      .map((fault): Action => ({ kind: "send", fault })),
  },
  {
    weight: 3,
    arbitrary: fc
      .boolean()
      .map((isStillRunning): Action => ({ kind: "archive", isStillRunning })),
  },
  {
    weight: 6,
    arbitrary: fc
      .record({
        crashAt: fc.option(fc.integer({ min: 0, max: 12 }), { freq: 2 }),
        isPowerCut: fc.boolean(),
        writesDuring: fc.boolean(),
      })
      .map((move): Action => ({ kind: "move", ...move })),
  },
  { weight: 5, arbitrary: fc.constant(MOVE) },
  {
    weight: 6,
    arbitrary: fc.constantFrom<Action>(
      { kind: "write" },
      { kind: "stop" },
      { kind: "restore the task" },
      { kind: "cut or join the network" },
      { kind: "turn sending off or on" },
      { kind: "fill or empty the server" },
      { kind: "lose the bytes on the server" },
      { kind: "bring back" },
      PRUNE,
    ),
  },
  { weight: 1, arbitrary: fc.nat(POLICIES.length - 1).map(change) },
  {
    weight: 1,
    arbitrary: fc
      .integer({ min: 1, max: 7 })
      .map((daysBack): Action => ({ kind: "restore the server", daysBack })),
  },
  {
    weight: 1,
    arbitrary: fc
      .constantFrom(-365, -7, 0, 7, 365)
      .map((days): Action => ({ kind: "set the clock", days })),
  },
);

const OPENING: fc.Arbitrary<readonly Action[]> = fc.constantFrom<
  readonly Action[]
>([], [SEND, ARCHIVE], [SEND, ARCHIVE, MOVE], [SEND, ARCHIVE, MOVE, wait(7)]);

const SPEC_7 =
  "ADR-0357; the storage spec, section 7: a session leaves only once the server is proven to hold all of it";

const ORACLE: Oracle<History> = {
  name: "storage move",
  owns: [
    "packages/core/src/modules/storage-move/services/storage-move-step/storage-move-step.service.ts",
    "packages/core/src/modules/storage-move/domain/storage-move/storage-move.aggregate.ts",
    "packages/core/src/modules/storage-move/domain/services/move-checks/move-checks.domain-service.ts",
    "packages/core/src/modules/storage-move/domain/services/server-deletion/server-deletion.domain-service.ts",
  ],
  laws: [
    {
      id: "never-lost-because-of-a-move",
      statement:
        "what is no longer on this device is whole on the server, as it last was here, unless a rule of the server the user was shown deleted it later",
      authority: SPEC_7,
    },
    {
      id: "what-left-is-remembered",
      statement:
        "what is no longer on this device is known to be on its server, even after a power cut that took back what the disk had not written",
      authority: "ADR-0357",
    },
    {
      id: "an-open-session-never-leaves",
      statement: "a session leaves once its task is archived and it stopped",
      authority: SPEC_7,
    },
    {
      id: "what-left-can-go-on",
      statement: "only a session its agent can go on with leaves",
      authority: SPEC_7,
    },
    {
      id: "leaves-seven-days-after-the-proof",
      statement:
        "a session leaves seven days at least after the server was first proven to hold it as it is",
      authority: SPEC_7,
    },
    {
      id: "not-about-to-be-deleted",
      statement:
        "nothing leaves that the server would delete within 30 days, by the rules it told",
      authority: "ADR-0357; the storage spec, section 10, point 2",
    },
    {
      id: "only-what-is-sent-leaves",
      statement:
        "nothing leaves of a Personal task, or while its sending is off",
      authority: SPEC_7,
    },
  ],
  limits:
    "The files, the read-back and the server are models: their own specs hold them. The server waits 7 days before a stricter rule and after it is put back, as ADR-0354 says. The 7 days are counted on the clock of the server, so this device's clock may be set at will; a server too old to tell its time leaves this device's clock to count them. A server put back to a backup older than the 7 days a session waits may have lost it: no history goes that far back.",
  checkpoints: {
    kept: "never-lost-because-of-a-move",
    remembered: "what-left-is-remembered",
    closed: "an-open-session-never-leaves",
    "able to go on": "what-left-can-go-on",
    "waited seven days": "leaves-seven-days-after-the-proof",
    "not about to be deleted": "not-about-to-be-deleted",
    allowed: "only-what-is-sent-leaves",
  },
  histories: fc
    .record({
      isPersonal: fc.boolean(),
      agentContinues: fc.constantFrom(true, true, true, false),
      policy: fc.constantFrom(0, 0, 0, 1, 2, 3, 4, 5, 6),
      opening: OPENING,
      rest: fc.array(ACTIONS, { maxLength: 40 }),
    })
    .map(({ isPersonal, opening, rest, ...start }) => ({
      ...start,
      isPersonal: isPersonal && rest.length % 3 === 0,
      actions: [...opening, ...rest],
    })),
  constructed: CONSTRUCTED,
  model,
  driver: driverWith({}),
  reach: {
    states: ["moves", "crashes", "restores the server", "changes the policy"],
    classify: ({ actions }) =>
      actions.flatMap((action) => [
        ...(action.kind === "move" ? ["moves"] : []),
        ...(action.kind === "move" && action.crashAt !== null
          ? ["crashes"]
          : []),
        ...(action.kind === "restore the server"
          ? ["restores the server"]
          : []),
        ...(action.kind === "change the policy" ? ["changes the policy"] : []),
      ]),
  },
  calibrations: [
    ...(
      [
        ["open", "an-open-session-never-leaves"],
        ["agent-cannot-continue", "what-left-can-go-on"],
        ["sending-off", "only-what-is-sent-leaves"],
        ["not-kept-by-server", "not-about-to-be-deleted"],
        ["about-to-be-deleted", "not-about-to-be-deleted"],
      ] as const
    ).map(([reason, law]) => ({
      name: `without the check ${reason}`,
      laws: [law],
      driver: driverWith({ checksLeftOut: [reason] }),
    })),
    {
      name: "what the server acknowledged taken as kept",
      laws: ["never-lost-because-of-a-move"],
      driver: driverWith({ trustsWhatWasAcknowledged: true }),
    },
    {
      name: "the rest of the conversation not read back",
      laws: ["never-lost-because-of-a-move"],
      driver: driverWith({ forgetsTheRest: true }),
    },
    {
      name: "what is taken away not looked at again",
      laws: ["never-lost-because-of-a-move"],
      driver: driverWith({ takesAwayWithoutLooking: true }),
    },
    {
      name: "not proven again on the day it leaves",
      laws: ["never-lost-because-of-a-move"],
      driver: driverWith({ neverProvesAgain: true }),
    },
    {
      name: "what a crash left aside forgotten",
      laws: ["never-lost-because-of-a-move"],
      driver: driverWith({ forgetsWhatIsAside: true }),
    },
    {
      name: "said to be here without a look",
      laws: ["what-left-is-remembered", "never-lost-because-of-a-move"],
      driver: driverWith({
        saysItIsHereWithoutLooking: true,
        doesNotWaitForTheDisk: true,
      }),
    },
    {
      name: "deleted before the disk wrote the move",
      laws: ["what-left-is-remembered", "never-lost-because-of-a-move"],
      driver: driverWith({ doesNotWaitForTheDisk: true }),
    },
    {
      name: "no seven days",
      laws: [
        "leaves-seven-days-after-the-proof",
        "never-lost-because-of-a-move",
      ],
      driver: driverWith({ waits: 0 }),
    },
    {
      name: "deleted before the move is written down",
      laws: ["never-lost-because-of-a-move"],
      driver: driverWith({ deletesBeforeItIsWritten: true }),
    },
  ],
};

oracleSuite(ORACLE, { runs: 3000 });
