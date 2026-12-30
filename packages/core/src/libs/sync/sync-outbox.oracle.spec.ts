import type {
  SyncOutbox,
  SyncRow,
  SyncWriter,
} from "@repo/core/libs/sync/sync-outbox";
import {
  type Calibration,
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import {
  SYNC_OUTBOX_IMPLEMENTATIONS,
  type SyncOutboxBed,
  type SyncOutboxImplementation,
} from "@repo/core/test-utils/sync-outbox-implementations";
import * as fc from "fast-check";
import { afterAll } from "vitest";

type Action =
  | { kind: "open"; org: number }
  | { kind: "close"; org: number }
  | { kind: "write"; row: number }
  | { kind: "erase"; row: number }
  | { kind: "tick"; ms: number }
  | { kind: "page"; org: number; limit: number }
  | { kind: "waiting"; org: number }
  | {
      kind: "acknowledge";
      org: number;
      sent: { row: number; shift: number }[];
    }
  | { kind: "drop"; org: number; rows: number[] }
  | { kind: "mark" }
  | { kind: "upload"; org: number; since: number | null; limit: number };

interface History {
  orgOfRow: number[];
  actions: Action[];
}

type Traits = Pick<
  SyncOutboxImplementation,
  | "queues"
  | "writableWhenClosed"
  | "uploads"
  | "writeTakesMs"
  | "sendsDroppedAgain"
  | "erases"
>;

const LAWS: Law[] = [
  {
    id: "queues-its-writes-while-open",
    statement:
      "a write, a deletion included, queues its row in the outbox of the row's organisation if and only if that outbox is open, as one entry however often the row is written, and opening or closing one organisation leaves the others as they are",
    authority:
      'ADR-0096: "The outbox target is one row, present only while this Mac is attached", "Ten writes of one task make one entry at revision 10", "A deletion is queued like any write, since the row stays with its `deleted_at`"; ADR-0183: "an entry goes to the outbox of its row\'s org_id [...] closing one organisation leaves the others open"; sync-outbox.spec.ts: "queues what is written while it is open, for its organisation alone", "queues nothing written once it is closed"',
  },
  {
    id: "closing-keeps-what-waits",
    statement: "closing an organisation's outbox keeps every entry it held",
    authority:
      'ADR-0096: "Disconnect closes both outboxes, keeps their entries and the row"; sync-outbox.spec.ts: "[...] and keeps it once closed"',
  },
  {
    id: "counts-what-waits",
    statement:
      "waiting answers the number of entries of that organisation alone",
    authority:
      'ADR-0118: "Each outbox answers its own `waiting`, honestly"; sync-outbox.spec.ts: "queues what is written while it is open, for its organisation alone" (waiting of the other organisation is 0)',
  },
  {
    id: "pages-in-change-order",
    statement:
      "an outbox page holds the first entries of that organisation in the order of the instant each row last changed, then its id, at most the limit, each read as the row is now, its deletion included",
    authority:
      'sync-outbox.spec.ts: "hands out its queue by pages, in the order the rows changed"; ADR-0097: "read in `(updated_at, id)` order [...] the outbox pages follow the same bounds"; ADR-0096: "it holds no copy of the row, which the engine reads when it sends", "the row stays with its `deleted_at`"',
  },
  {
    id: "acknowledges-only-the-sent-revision",
    statement:
      "acknowledging removes an entry of that organisation only when a sent revision is the entry's current one, and each write of a waiting row adds one to its revision, so a revision sent before a newer write keeps the entry",
    authority:
      'ADR-0097: "remove an entry only when the revision it sent is still the entry\'s"; ADR-0096: "a revision that counts the writes since it was queued"; sync-outbox.spec.ts: "acknowledges an entry only at the revision that was sent"',
  },
  {
    id: "drops-whatever-the-revision",
    statement:
      "dropping removes the entries of the rows named in that organisation, whatever their revision, and nothing else",
    authority:
      'sync-outbox.spec.ts: "drops the entries it is told, whatever their revision"; ADR-0097: "Refused [...] the entry is dropped, never sent again"',
  },
  {
    id: "uploads-its-rows-by-pages",
    statement:
      "the upload walks the rows of that organisation from the rows themselves, those not deleted with no bound or those changed at the bound or after it, deletions included, by pages in the order of their last change then id, each page from where the last ended, and counts the same rows; an outbox with nothing to upload answers empty",
    authority:
      'sync-outbox.spec.ts: "uploads the rows of its organisation by pages, in the order they changed, from where the last page ended", "has nothing to upload"; ADR-0097: "read in `(updated_at, id)` order from the rows themselves, not from the outbox"; sync GLOSSARY "First upload": "every one not deleted the first time, then those changed since it last detached"; ADR-0118: "An outbox that has nothing of one kind answers it empty"',
  },
];

const LIMITS =
  "Four rows in two organisations, plus a third organisation that never writes. Each write changes something the server keeps: the automation outbox queues no other. Only the task, task activity, automation and comment beds delete a row, and a deleted row is never written or deleted again; no row is moved and no Leave runs: the bed has no such step. An acknowledgement whose outcome hangs on a revision of an earlier entry of the same row, or on a revision never handed out, is not generated: SyncEngineService runs one push at a time per organisation and acknowledges only what that push read, so no caller sends one. A write while a non-writable outbox is closed opens it first, as its bed does. The document outboxes send a dropped row again at the next scan of its task (sync GLOSSARY, Carry), which the model leaves out: no drop is generated for them.";

const CHECKPOINTS = {
  opened: "queues-its-writes-while-open",
  queued: "queues-its-writes-while-open",
  closed: "closing-keeps-what-waits",
  waiting: "counts-what-waits",
  page: "pages-in-change-order",
  acknowledged: "acknowledges-only-the-sent-revision",
  dropped: "drops-whatever-the-revision",
  erased: "queues-its-writes-while-open",
  "upload-page": "uploads-its-rows-by-pages",
  "upload-count": "uploads-its-rows-by-pages",
};

const ROWS = 4;
const ORGS = 3;
const MAX_ACTIONS = 14;
const ALL_ENTRIES = 1000;
const FOREIGN = -1;
const UNWRITTEN_ID = "0190a3c2-7b1e-7c00-8000-0000ffffff0";

const WRITERS: SyncWriter[] = [1, 2, 3].map((index) => ({
  orgId: `0193f5a0-7c1e-7a00-8000-00000000${String(index).padStart(2, "0")}a0`,
  owner: `0193f5a0-7c1e-7a00-8000-00000000${String(index).padStart(2, "0")}b0`,
}));

function writerOf(org: number): SyncWriter {
  const writer = WRITERS[org];
  if (writer === undefined) {
    throw new Error(`no organisation ${String(org)}`);
  }
  return writer;
}

const org = fc.nat(ORGS - 1);
const row = fc.nat(ROWS - 1);
const limit = fc.integer({ min: 1, max: 5 });

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("write"), row }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("open"), org }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("close"), org }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("tick"),
      ms: fc.constantFrom(0, 1, 7),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({ kind: fc.constant("page"), org, limit }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("waiting"), org }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("acknowledge"),
      org,
      sent: fc.array(
        fc.record({ row, shift: fc.integer({ min: -1, max: 1 }) }),
        { maxLength: 3 },
      ),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("drop"),
      org,
      rows: fc.array(row, { maxLength: 3 }),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("mark") }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("upload"),
      org,
      since: fc.option(fc.nat(3)),
      limit,
    }),
  },
);

const erase: fc.Arbitrary<Action> = fc.record({
  kind: fc.constant("erase"),
  row,
});

function generatedFor(traits: Traits): fc.Arbitrary<History> {
  const steps = traits.sendsDroppedAgain
    ? action.filter((step) => step.kind !== "drop")
    : action;
  return fc.record({
    orgOfRow: fc.array(fc.nat(1), { minLength: ROWS, maxLength: ROWS }),
    actions: fc.array(
      traits.erases
        ? fc.oneof(
            { weight: 6, arbitrary: steps },
            { weight: 1, arbitrary: erase },
          )
        : steps,
      { maxLength: MAX_ACTIONS },
    ),
  });
}

interface Entry {
  generation: number;
  writes: number;
}

interface Simulation {
  observations: Observation[];
  states: string[];
  excluded: boolean;
}

function orgOf(history: History, at: number): number {
  return history.orgOfRow[at] ?? 0;
}

function sinceOf(
  marks: readonly number[],
  since: number | null,
): number | null {
  return since === null || marks.length === 0
    ? null
    : (marks[since % marks.length] ?? null);
}

function pagesOf<T>(items: readonly T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    pages.push(items.slice(start, start + size));
  }
  return [...pages, []];
}

type StepOf<Kind extends Action["kind"]> = Extract<Action, { kind: Kind }>;

class OutboxModel {
  public readonly observations: Observation[] = [];
  public readonly states = new Set<string>();
  public excluded = false;
  readonly #open = new Set<number>();
  readonly #changedAt = new Map<number, number>();
  readonly #deleted = new Set<number>();
  readonly #entries = new Map<number, Entry>();
  readonly #seen = new Map<number, Entry>();
  readonly #marks: number[] = [];
  #generations = 0;
  #now = 0;

  public constructor(
    private readonly history: History,
    private readonly traits: Traits,
  ) {}

  public play(step: Action): void {
    switch (step.kind) {
      case "open":
        return this.opened(step);
      case "close":
        return this.closed(step);
      case "write":
        return this.written(step);
      case "erase":
        return this.erased(step);
      case "tick":
        this.#now += step.ms;
        return;
      case "page":
        return this.paged(step);
      case "waiting":
        return this.observe("waiting", this.waitingIn(step.org).length);
      case "acknowledge":
        return this.acknowledged(step);
      case "drop":
        return this.dropped(step);
      case "mark":
        this.#marks.push(this.#now);
        return;
      case "upload":
        return this.uploaded(step);
    }
  }

  public finish(): void {
    for (let target = 0; target < ORGS; target += 1) {
      this.observe("waiting", this.waitingIn(target).length);
      this.observe("page", this.stamped(this.waitingIn(target)));
    }
  }

  private observe(checkpoint: string, value: unknown): void {
    this.observations.push({ checkpoint, value });
  }

  private inChangeOrder(rows: readonly number[]): number[] {
    return rows.toSorted(
      (left, right) =>
        (this.#changedAt.get(left) ?? 0) - (this.#changedAt.get(right) ?? 0) ||
        left - right,
    );
  }

  private waitingIn(target: number): number[] {
    return this.inChangeOrder(
      [...this.#entries.keys()].filter(
        (at) => orgOf(this.history, at) === target,
      ),
    );
  }

  private stamped(rows: readonly number[]): object[] {
    return rows.map((at) => ({
      row: at,
      at: this.#changedAt.get(at) ?? 0,
      deleted: this.#deleted.has(at),
    }));
  }

  private members(): number[][] {
    return Array.from({ length: ORGS }, (_, target) =>
      this.waitingIn(target).toSorted((left, right) => left - right),
    );
  }

  private tied(rows: readonly number[]): boolean {
    return (
      new Set(rows.map((at) => this.#changedAt.get(at))).size < rows.length
    );
  }

  private opened({ org: target }: StepOf<"open">): void {
    if (this.#open.has(target)) this.states.add("opened twice");
    this.#open.add(target);
    this.observe("opened", this.members());
  }

  private closed({ org: target }: StepOf<"close">): void {
    if (this.waitingIn(target).length > 0) {
      this.states.add("closed while waiting");
    }
    this.#open.delete(target);
    this.observe("closed", this.members());
  }

  private written({ row: at }: StepOf<"write">): void {
    this.excluded ||= this.#deleted.has(at);
    this.change(at);
    this.observe("queued", this.members());
  }

  private erased({ row: at }: StepOf<"erase">): void {
    this.excluded ||= this.#deleted.has(at) || !this.#changedAt.has(at);
    this.states.add("deleted a row");
    this.change(at);
    this.#deleted.add(at);
    this.observe("erased", this.members());
  }

  private change(at: number): void {
    const target = orgOf(this.history, at);
    if (!this.traits.writableWhenClosed) this.#open.add(target);
    if (this.#changedAt.has(at)) this.states.add("wrote a row again");
    this.#changedAt.set(at, this.#now);
    this.#now += this.traits.writeTakesMs;
    if (this.traits.queues) this.queue(at, this.#open.has(target));
  }

  private queue(at: number, open: boolean): void {
    const entry = this.#entries.get(at);
    if (!open) {
      this.states.add("written while closed");
    } else if (entry === undefined) {
      this.#generations += 1;
      this.#entries.set(at, { generation: this.#generations, writes: 1 });
      if (this.#seen.has(at)) this.states.add("queued again once sent");
    } else {
      entry.writes += 1;
      this.states.add("written again while waiting");
    }
  }

  private paged({ org: target, limit: size }: StepOf<"page">): void {
    const waiting = this.waitingIn(target);
    const page = waiting.slice(0, size);
    if (page.length < waiting.length) {
      this.states.add("paged part of the queue");
    }
    if (this.tied(page)) this.states.add("paged rows changed at one instant");
    for (const at of page) {
      const entry = this.#entries.get(at);
      if (entry !== undefined) this.#seen.set(at, { ...entry });
    }
    this.observe("page", this.stamped(page));
  }

  private acknowledged({ org: target, sent }: StepOf<"acknowledge">): void {
    const removed = sent.filter(({ row: at, shift }) =>
      this.acknowledges({ at, shift, target }),
    );
    for (const { row: at } of removed) this.#entries.delete(at);
    this.observe("acknowledged", this.members());
  }

  private acknowledges({
    at,
    shift,
    target,
  }: {
    at: number;
    shift: number;
    target: number;
  }): boolean {
    const entry = this.#entries.get(at);
    if (entry === undefined) return false;
    if (orgOf(this.history, at) !== target) {
      this.states.add("acknowledged in another organisation");
      return false;
    }
    const sight = this.#seen.get(at);
    if (sight === undefined || sight.generation !== entry.generation) {
      this.excluded ||= sight !== undefined || shift >= 1;
      return false;
    }
    const sentRevision = sight.writes + shift;
    if (entry.writes === sentRevision) {
      this.states.add(
        shift > 0
          ? "acknowledged a revision written after the page"
          : "acknowledged the revision sent",
      );
      return true;
    }
    this.states.add(
      shift === 0
        ? "kept an entry written again since it was sent"
        : "kept an entry acknowledged at another revision",
    );
    return false;
  }

  private dropped({ org: target, rows }: StepOf<"drop">): void {
    for (const at of rows) {
      if (!this.#entries.has(at)) continue;
      if (orgOf(this.history, at) === target) {
        this.#entries.delete(at);
        this.states.add("dropped an entry");
      } else {
        this.states.add("dropped in another organisation");
      }
    }
    this.observe("dropped", this.members());
  }

  private uploaded(step: StepOf<"upload">): void {
    const since = sinceOf(this.#marks, step.since);
    const rows = this.traits.uploads
      ? this.inChangeOrder(
          [...this.#changedAt.keys()].filter(
            (at) =>
              orgOf(this.history, at) === step.org &&
              (since === null
                ? !this.#deleted.has(at)
                : (this.#changedAt.get(at) ?? 0) >= since),
          ),
        )
      : [];
    if (rows.some((at) => this.#deleted.has(at))) {
      this.states.add("uploaded a deleted row since a bound");
    }
    if (
      this.traits.uploads &&
      since === null &&
      [...this.#deleted].some((at) => orgOf(this.history, at) === step.org)
    ) {
      this.states.add("left a deleted row out of the first upload");
    }
    if (since !== null && rows.length > 0) {
      this.states.add("uploaded since a bound");
    }
    if (
      since !== null &&
      rows.some((at) => this.#changedAt.get(at) === since)
    ) {
      this.states.add("uploaded a row changed at the bound");
    }
    if (rows.length > step.limit) this.states.add("uploaded across pages");
    if (this.tied(rows))
      this.states.add("uploaded rows changed at one instant");
    for (const page of pagesOf(rows, step.limit)) {
      this.observe("upload-page", this.stamped(page));
    }
    this.observe("upload-count", rows.length);
  }
}

function simulate(history: History, traits: Traits): Simulation {
  const model = new OutboxModel(history, traits);
  for (const step of history.actions) model.play(step);
  model.finish();
  return {
    observations: model.observations,
    states: [...model.states],
    excluded: model.excluded,
  };
}

type Wrap = (outbox: SyncOutbox) => SyncOutbox;

type Observe = (checkpoint: string, value: unknown) => void;

interface Scene {
  history: History;
  observe: Observe;
  wrap: Wrap;
  firstIndex: number;
}

class OutboxRun {
  readonly #outbox: SyncOutbox;
  readonly #start: number;
  readonly #ids = new Map<number, string>();
  readonly #rows = new Map<string, number>();
  readonly #seen = new Map<number, number>();
  readonly #marks: Date[] = [];
  #attached: number | null = null;

  public constructor(
    private readonly bed: SyncOutboxBed,
    private readonly scene: Scene,
  ) {
    this.#outbox = scene.wrap(bed.outbox);
    this.#start = bed.now().getTime();
  }

  public async play(step: Action): Promise<void> {
    switch (step.kind) {
      case "open":
        await this.#outbox.open(writerOf(step.org).orgId);
        return this.observe("opened", await this.members());
      case "close":
        await this.#outbox.close(writerOf(step.org).orgId);
        return this.observe("closed", await this.members());
      case "write":
        return this.written(step);
      case "erase":
        await this.attach(step.row);
        await this.bed.erase(this.scene.firstIndex + step.row);
        return this.observe("erased", await this.members());
      case "tick":
        return this.bed.advance(step.ms);
      case "page":
        return this.paged(step);
      case "waiting":
        return this.observe(
          "waiting",
          await this.#outbox.waiting(writerOf(step.org)),
        );
      case "acknowledge":
        return this.acknowledged(step);
      case "drop":
        await this.#outbox.drop(
          writerOf(step.org),
          step.rows.map((at) => this.idOf(at)),
        );
        return this.observe("dropped", await this.members());
      case "mark":
        this.#marks.push(this.bed.now());
        return;
      case "upload":
        return this.uploaded(step);
    }
  }

  public async finish(): Promise<void> {
    for (let target = 0; target < ORGS; target += 1) {
      const writer = writerOf(target);
      this.observe("waiting", await this.#outbox.waiting(writer));
      const entries = await this.#outbox.outboxPage(writer, ALL_ENTRIES);
      this.observe("page", this.stamped(entries.map(({ args }) => args)));
    }
  }

  private observe(checkpoint: string, value: unknown): void {
    this.scene.observe(checkpoint, value);
  }

  private idOf(at: number): string {
    return this.#ids.get(at) ?? `${UNWRITTEN_ID}${String(at)}`;
  }

  private stamped(found: readonly SyncRow[]): object[] {
    return found.map((args) => ({
      row: this.#rows.get(args.id) ?? FOREIGN,
      at: Date.parse(args.updatedAt) - this.#start,
      deleted: typeof Reflect.get(args, "deletedAt") === "string",
    }));
  }

  private async members(): Promise<number[][]> {
    const members: number[][] = [];
    for (let target = 0; target < ORGS; target += 1) {
      const entries = await this.#outbox.outboxPage(
        writerOf(target),
        ALL_ENTRIES,
      );
      members.push(
        entries
          .map(({ args }) => this.#rows.get(args.id) ?? FOREIGN)
          .toSorted((left, right) => left - right),
      );
    }
    return members;
  }

  private async attach(at: number): Promise<void> {
    const target = orgOf(this.scene.history, at);
    if (this.#attached !== target) {
      await this.bed.attach(writerOf(target));
      this.#attached = target;
    }
  }

  private async written({ row: at }: StepOf<"write">): Promise<void> {
    await this.attach(at);
    if (this.#ids.has(at)) {
      await this.bed.rewrite(this.scene.firstIndex + at);
    } else {
      const id = await this.bed.write(this.scene.firstIndex + at);
      this.#ids.set(at, id);
      this.#rows.set(id, at);
    }
    this.observe("queued", await this.members());
  }

  private async paged({
    org: target,
    limit: size,
  }: StepOf<"page">): Promise<void> {
    const entries = await this.#outbox.outboxPage(writerOf(target), size);
    for (const { args, revision } of entries) {
      const at = this.#rows.get(args.id);
      if (at !== undefined) this.#seen.set(at, revision);
    }
    this.observe("page", this.stamped(entries.map(({ args }) => args)));
  }

  private async acknowledged({
    org: target,
    sent,
  }: StepOf<"acknowledge">): Promise<void> {
    await this.#outbox.acknowledge(
      writerOf(target),
      sent.map(({ row: at, shift }) => ({
        id: this.idOf(at),
        revision: (this.#seen.get(at) ?? 0) + shift,
      })),
    );
    this.observe("acknowledged", await this.members());
  }

  private async uploaded(step: StepOf<"upload">): Promise<void> {
    const since =
      step.since === null || this.#marks.length === 0
        ? null
        : (this.#marks[step.since % this.#marks.length] ?? null);
    const scope = { ...writerOf(step.org), since };
    let after: { updatedAt: Date; id: string } | null = null;
    for (let page = 0; page <= ROWS + 1; page += 1) {
      const found = await this.#outbox.uploadPage({
        ...scope,
        after,
        limit: step.limit,
      });
      this.observe("upload-page", this.stamped(found));
      const last = found.at(-1);
      if (last === undefined) break;
      after = { updatedAt: new Date(last.updatedAt), id: last.id };
    }
    this.observe("upload-count", await this.#outbox.uploadCount(scope));
  }
}

interface Lent {
  bed: SyncOutboxBed;
  firstIndex: number;
  giveBack: () => Promise<void>;
}

type Lend = () => Promise<Lent>;

function bedOfItsOwn(implementation: SyncOutboxImplementation): Lend {
  return async () => {
    const bed = await implementation.boot();
    return { bed, firstIndex: 0, giveBack: () => bed.close() };
  };
}

function oneBedForAll(implementation: SyncOutboxImplementation): Lend {
  let booting: Promise<{
    bed: SyncOutboxBed;
    reset: () => Promise<void>;
  }> | null = null;
  let lent = 0;
  const boot = async (): Promise<{
    bed: SyncOutboxBed;
    reset: () => Promise<void>;
  }> => {
    const bed = await implementation.boot();
    return { bed, reset: await bed.resets() };
  };
  afterAll(async () => {
    await (await booting)?.bed.close();
  });
  return async () => {
    booting ??= boot();
    const { bed, reset } = await booting;
    const firstIndex = lent * ROWS;
    lent += 1;
    return { bed, firstIndex, giveBack: reset };
  };
}

function driverOf(lend: Lend, wrap: Wrap): Driver<History> {
  return async (history, observe) => {
    const { bed, firstIndex, giveBack } = await lend();
    try {
      const run = new OutboxRun(bed, { history, observe, wrap, firstIndex });
      for (const step of history.actions) await run.play(step);
      await run.finish();
    } finally {
      await giveBack();
    }
  };
}

const AS_IT_IS: Wrap = (outbox) => outbox;

function wrapping(changes: Partial<SyncOutbox>): Wrap {
  return (outbox) => ({
    name: outbox.name,
    pageMax: outbox.pageMax,
    open: changes.open ?? ((orgId) => outbox.open(orgId)),
    close: changes.close ?? ((orgId) => outbox.close(orgId)),
    waiting: changes.waiting ?? ((writer) => outbox.waiting(writer)),
    uploadPage: changes.uploadPage ?? ((input) => outbox.uploadPage(input)),
    uploadCount: changes.uploadCount ?? ((scope) => outbox.uploadCount(scope)),
    outboxPage:
      changes.outboxPage ?? ((orgId, size) => outbox.outboxPage(orgId, size)),
    acknowledge:
      changes.acknowledge ?? ((orgId, sent) => outbox.acknowledge(orgId, sent)),
    drop: changes.drop ?? ((writer, ids) => outbox.drop(writer, ids)),
    requeue: changes.requeue ?? ((writer, ids) => outbox.requeue(writer, ids)),
  });
}

const ACKNOWLEDGES_ANY_REVISION: Wrap = (outbox) =>
  wrapping({
    acknowledge: (writer, sent) =>
      outbox.drop(
        writer,
        sent.map(({ id }) => id),
      ),
  })(outbox);

const PAGES_NEWEST_FIRST: Wrap = (outbox) =>
  wrapping({
    outboxPage: async (writer, size) =>
      (await outbox.outboxPage(writer, ALL_ENTRIES))
        .toReversed()
        .slice(0, size),
  })(outbox);

const FORGETS_ON_CLOSE: Wrap = (outbox) =>
  wrapping({
    close: async (orgId) => {
      for (const writer of WRITERS.filter((known) => known.orgId === orgId)) {
        const entries = await outbox.outboxPage(writer, ALL_ENTRIES);
        await outbox.drop(
          writer,
          entries.map(({ args }) => args.id),
        );
      }
      await outbox.close(orgId);
    },
  })(outbox);

const UPLOADS_EVERYTHING: Wrap = (outbox) =>
  wrapping({
    uploadPage: (input) => outbox.uploadPage({ ...input, since: null }),
  })(outbox);

const NEVER_CLOSES: Wrap = (outbox) =>
  wrapping({ close: () => Promise.resolve() })(outbox);

function calibrationsOf(
  implementation: SyncOutboxImplementation,
  lend: Lend,
): Calibration<History>[] {
  const queueing: Calibration<History>[] = [
    {
      name: "an outbox that acknowledges whatever the revision",
      laws: ["acknowledges-only-the-sent-revision"],
      driver: driverOf(lend, ACKNOWLEDGES_ANY_REVISION),
    },
    {
      name: "an outbox that pages its newest entries first",
      laws: ["pages-in-change-order"],
      driver: driverOf(lend, PAGES_NEWEST_FIRST),
    },
    {
      name: "an outbox that forgets what waits when it closes",
      laws: ["closing-keeps-what-waits"],
      driver: driverOf(lend, FORGETS_ON_CLOSE),
    },
  ];
  const writable: Calibration<History>[] = [
    {
      name: "an outbox that never closes",
      laws: ["queues-its-writes-while-open"],
      driver: driverOf(lend, NEVER_CLOSES),
    },
  ];
  const uploading: Calibration<History>[] = [
    {
      name: "an upload that ignores its bound",
      laws: ["uploads-its-rows-by-pages"],
      driver: driverOf(lend, UPLOADS_EVERYTHING),
    },
  ];
  return [
    ...(implementation.queues ? queueing : []),
    ...(implementation.queues && implementation.writableWhenClosed
      ? writable
      : []),
    ...(implementation.uploads ? uploading : []),
  ];
}

function statesOf(traits: Traits): string[] {
  const queueing = [
    ...(traits.writableWhenClosed ? ["written while closed"] : []),
    "written again while waiting",
    "queued again once sent",
    "closed while waiting",
    "paged part of the queue",
    "acknowledged the revision sent",
    "acknowledged a revision written after the page",
    "kept an entry written again since it was sent",
    "kept an entry acknowledged at another revision",
    "acknowledged in another organisation",
  ];
  const dropping = ["dropped an entry", "dropped in another organisation"];
  const uploading = [
    "uploaded since a bound",
    "uploaded a row changed at the bound",
    "uploaded across pages",
  ];
  const instant = [
    ...(traits.queues ? ["paged rows changed at one instant"] : []),
    ...(traits.uploads ? ["uploaded rows changed at one instant"] : []),
  ];
  const erasing = [
    "deleted a row",
    ...(traits.uploads
      ? [
          "uploaded a deleted row since a bound",
          "left a deleted row out of the first upload",
        ]
      : []),
  ];
  return [
    "opened twice",
    "wrote a row again",
    ...(traits.erases ? erasing : []),
    ...(traits.queues ? queueing : []),
    ...(traits.queues && !traits.sendsDroppedAgain ? dropping : []),
    ...(traits.uploads ? uploading : []),
    ...(traits.writeTakesMs === 0 ? instant : []),
  ];
}

const A = 0;
const B = 1;
const STRANGER = 2;

const CONSTRUCTED: Record<string, History> = {
  "a stale acknowledgement after a newer write, then the fresh one": {
    orgOfRow: [A, A, B, B],
    actions: [
      { kind: "open", org: A },
      { kind: "open", org: A },
      { kind: "write", row: 0 },
      { kind: "tick", ms: 1 },
      { kind: "write", row: 1 },
      { kind: "page", org: A, limit: 5 },
      { kind: "tick", ms: 1 },
      { kind: "write", row: 0 },
      {
        kind: "acknowledge",
        org: A,
        sent: [
          { row: 0, shift: 0 },
          { row: 1, shift: 0 },
        ],
      },
      { kind: "page", org: A, limit: 1 },
      { kind: "acknowledge", org: A, sent: [{ row: 0, shift: 0 }] },
      { kind: "waiting", org: A },
    ],
  },
  "an entry sent, written again, queued anew and acknowledged ahead": {
    orgOfRow: [A, A, B, B],
    actions: [
      { kind: "open", org: A },
      { kind: "write", row: 0 },
      { kind: "page", org: A, limit: 1 },
      { kind: "acknowledge", org: A, sent: [{ row: 0, shift: -1 }] },
      { kind: "acknowledge", org: A, sent: [{ row: 0, shift: 0 }] },
      { kind: "tick", ms: 7 },
      { kind: "write", row: 0 },
      { kind: "page", org: A, limit: 1 },
      { kind: "write", row: 0 },
      { kind: "acknowledge", org: A, sent: [{ row: 0, shift: 1 }] },
    ],
  },
  "two organisations, one closed, acknowledged and dropped across": {
    orgOfRow: [A, B, A, B],
    actions: [
      { kind: "open", org: A },
      { kind: "open", org: B },
      { kind: "write", row: 0 },
      { kind: "write", row: 1 },
      { kind: "close", org: A },
      { kind: "write", row: 2 },
      { kind: "write", row: 0 },
      { kind: "page", org: B, limit: 5 },
      { kind: "page", org: A, limit: 5 },
      { kind: "acknowledge", org: B, sent: [{ row: 0, shift: 0 }] },
      { kind: "drop", org: STRANGER, rows: [0, 1] },
      { kind: "drop", org: B, rows: [1, 3] },
      { kind: "waiting", org: B },
      { kind: "drop", org: A, rows: [0] },
    ],
  },
  "a deleted row, queued, left out of the first upload and sent since a bound":
    {
      orgOfRow: [A, A, B, A],
      actions: [
        { kind: "write", row: 0 },
        { kind: "write", row: 1 },
        { kind: "tick", ms: 1 },
        { kind: "mark" },
        { kind: "open", org: A },
        { kind: "erase", row: 0 },
        { kind: "write", row: 1 },
        { kind: "page", org: A, limit: 5 },
        { kind: "upload", org: A, since: null, limit: 5 },
        { kind: "upload", org: A, since: 0, limit: 5 },
      ],
    },
  "rows changed at one instant, paged and uploaded one at a time": {
    orgOfRow: [A, A, A, A],
    actions: [
      { kind: "open", org: A },
      { kind: "write", row: 1 },
      { kind: "write", row: 0 },
      { kind: "tick", ms: 1 },
      { kind: "mark" },
      { kind: "write", row: 3 },
      { kind: "write", row: 2 },
      { kind: "page", org: A, limit: 1 },
      { kind: "page", org: A, limit: 3 },
      { kind: "upload", org: A, since: null, limit: 1 },
      { kind: "upload", org: A, since: 0, limit: 1 },
      { kind: "upload", org: B, since: null, limit: 2 },
    ],
  },
};

function constructedFor(traits: Traits): Record<string, History> {
  return Object.fromEntries(
    Object.entries(CONSTRUCTED).map(([name, history]) => [
      name,
      {
        ...history,
        actions: history.actions.filter(
          (step) =>
            (!traits.sendsDroppedAgain || step.kind !== "drop") &&
            (traits.erases || step.kind !== "erase"),
        ),
      },
    ]),
  );
}

const RUNS_PER_IMPLEMENTATION = 60;

function oracleOf(
  implementation: SyncOutboxImplementation,
  lend: Lend,
): Oracle<History> {
  const simulated = (history: History): Simulation =>
    simulate(history, implementation);
  return {
    name: `sync outbox, on ${implementation.name}`,
    owns: [
      "packages/core/src/modules/task/services/task-outbox/task-outbox.service.ts",
      "packages/core/src/modules/comment/services/comment-thread-outbox/comment-thread-outbox.service.ts",
      "packages/core/src/modules/comment/services/comment-outbox/comment-outbox.service.ts",
      "packages/core/src/modules/comment/services/comment-resolution-outbox/comment-resolution-outbox.service.ts",
      "packages/core/src/modules/shareable-document/services/document-sync-outboxes/document-sync-outboxes.service.ts",
    ],
    laws: LAWS,
    limits: LIMITS,
    checkpoints: CHECKPOINTS,
    histories: generatedFor(implementation).filter(
      (history) => !simulated(history).excluded,
    ),
    constructed: constructedFor(implementation),
    model: (history) => simulated(history).observations,
    driver: driverOf(lend, AS_IT_IS),
    reach: {
      states: statesOf(implementation),
      classify: (history) => simulated(history).states,
    },
    calibrations: calibrationsOf(implementation, lend),
  };
}

const OPENED: Action[] = [
  { kind: "open", org: A },
  { kind: "write", row: 0 },
];

const STARTS: Readonly<Record<string, Action[]>> = {
  "a row written before the outbox opens": [
    { kind: "write", row: 0 },
    { kind: "tick", ms: 1 },
    { kind: "mark" },
    { kind: "open", org: A },
  ],
  "a row waiting": OPENED,
  "a row sent": [...OPENED, { kind: "page", org: A, limit: 5 }],
};

const EVERY_ACTION: Readonly<Record<string, Action>> = {
  "write the row": { kind: "write", row: 0 },
  "write another row": { kind: "write", row: 1 },
  "write a row of another organisation": { kind: "write", row: 2 },
  "delete the row": { kind: "erase", row: 0 },
  "a millisecond passes": { kind: "tick", ms: 1 },
  mark: { kind: "mark" },
  open: { kind: "open", org: A },
  close: { kind: "close", org: A },
  "open the other organisation": { kind: "open", org: B },
  "read a page of one": { kind: "page", org: A, limit: 1 },
  "acknowledge what was sent": {
    kind: "acknowledge",
    org: A,
    sent: [
      { row: 0, shift: 0 },
      { row: 1, shift: 0 },
    ],
  },
  "acknowledge a revision before": {
    kind: "acknowledge",
    org: A,
    sent: [{ row: 0, shift: -1 }],
  },
  "acknowledge a revision after": {
    kind: "acknowledge",
    org: A,
    sent: [{ row: 0, shift: 1 }],
  },
  "acknowledge in the other organisation": {
    kind: "acknowledge",
    org: B,
    sent: [{ row: 0, shift: 0 }],
  },
  "drop the row": { kind: "drop", org: A, rows: [0] },
  "drop in the other organisation": { kind: "drop", org: B, rows: [0] },
  "upload everything": { kind: "upload", org: A, since: null, limit: 1 },
  "upload since the mark": { kind: "upload", org: A, since: 0, limit: 1 },
};

function historyOf(actions: Action[]): History {
  return { orgOfRow: [A, A, B, B], actions };
}

function actionsFor(traits: Traits): Record<string, Action> {
  return Object.fromEntries(
    Object.entries(EVERY_ACTION).filter(
      ([, { kind }]) =>
        (traits.erases || kind !== "erase") &&
        (!traits.sendsDroppedAgain || kind !== "drop"),
    ),
  );
}

for (const implementation of SYNC_OUTBOX_IMPLEMENTATIONS) {
  oracleSuite(oracleOf(implementation, bedOfItsOwn(implementation)), {
    runs: RUNS_PER_IMPLEMENTATION,
  });
  exhaustiveSuite<History, Action[], Action>(
    oracleOf(implementation, oneBedForAll(implementation)),
    {
      starts: STARTS,
      actions: actionsFor(implementation),
      history: ({ start, actions }) => historyOf([...start, ...actions]),
      admissible: ({ start, actions }) =>
        !simulate(historyOf([...start, ...actions]), implementation).excluded,
      state: null,
    },
  );
}
