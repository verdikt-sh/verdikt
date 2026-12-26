import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";

import {
  check,
  type Driver,
  type Observation,
  type Oracle,
  traceOf,
  type Violation,
} from "@repo/core/test-utils/oracle";
import type { KnownFailure } from "@repo/core/test-utils/oracle-report";

export interface Sequence<Start, Action> {
  start: Start;
  actions: readonly Action[];
}

export interface ExhaustiveState<History> {
  model: (history: History) => unknown;
  observed: (trace: readonly Observation[]) => unknown;
}

export interface Exhaustive<History, Start, Action> {
  starts: Readonly<Record<string, Start>>;
  actions: Readonly<Record<string, Action>>;
  history: (sequence: Sequence<Start, Action>) => History;
  admissible: ((sequence: Sequence<Start, Action>) => boolean) | null;
  state: ExhaustiveState<History> | null;
}

export interface Limits {
  depth: number | null;
  histories: number | null;
  milliseconds: number | null;
}

export interface NamedSequence {
  start: string;
  actions: readonly string[];
}

export interface ExhaustiveFailure extends NamedSequence {
  violation: Violation;
  replays: { run: number; broken: number };
}

export interface KnownMeeting extends KnownFailure {
  met: number;
  others: readonly NamedSequence[];
}

interface DepthCount {
  depth: number;
  histories: number;
  pruned: number;
  milliseconds: number;
}

type Stop =
  | "failure"
  | "depth"
  | "histories"
  | "time"
  | "every state seen"
  | "no sequence left";

export interface Exploration {
  status: "running" | "passed" | "failed";
  stoppedBy: Stop | null;
  pruning: boolean;
  completedDepth: number | null;
  histories: number;
  pruned: number;
  milliseconds: number;
  depths: readonly DepthCount[];
  cut: DepthCount | null;
  known: readonly KnownMeeting[];
  leftOut: number;
  failure: ExhaustiveFailure | null;
}

export interface Subject<History, Start, Action> {
  oracle: Oracle<History>;
  driver: Driver<History>;
  exhaustive: Exhaustive<History, Start, Action>;
}

export interface Settings {
  limits: Limits;
  prunes: boolean;
  known?: readonly KnownFailure[];
  now: () => number;
  onDepth: (soFar: Exploration) => Promise<void>;
}

interface Path {
  start: string;
  before: Path | null;
  action: string | null;
}

const REPLAYS = 3;
const HISTORIES_BETWEEN_BREATHS = 100;
const OTHERS_KEPT = 5;

export function ranked(
  value: unknown,
  isInstant: (value: number, key: string) => boolean,
): unknown {
  const instants = new Set<number>();
  const walk = (
    [key, part]: readonly [string, unknown],
    replace: (instant: number) => unknown,
  ): unknown => {
    if (typeof part === "number") {
      return isInstant(part, key) ? replace(part) : part;
    }
    if (Array.isArray(part)) {
      return part.map((item: unknown) => walk([key, item], replace));
    }
    if (typeof part !== "object" || part === null) return part;
    return Object.fromEntries(
      Object.entries(part).map(([name, item]) => [
        name,
        walk([name, item], replace),
      ]),
    );
  };
  walk(["", value], (instant) => instants.add(instant));
  const order = [...instants].toSorted((left, right) => left - right);
  return walk(["", value], (instant) => ({ rank: order.indexOf(instant) }));
}

function namesOf(path: Path): NamedSequence {
  const actions: string[] = [];
  for (let at: Path | null = path; at !== null; at = at.before) {
    if (at.action !== null) actions.push(at.action);
  }
  return { start: path.start, actions: actions.toReversed() };
}

function holdsInOrder(
  actions: readonly string[],
  wanted: readonly string[],
): boolean {
  let found = 0;
  for (const action of actions) if (action === wanted[found]) found += 1;
  return found === wanted.length;
}

function given<Value>(
  values: Readonly<Record<string, Value>>,
  name: string,
): Value {
  const value = Object.entries(values).find(([key]) => key === name);
  if (value === undefined) throw new Error(`The oracle declares no "${name}"`);
  return value[1];
}

export function sequenceOf<History, Start, Action>(
  { starts, actions }: Exhaustive<History, Start, Action>,
  names: NamedSequence,
): Sequence<Start, Action> {
  return {
    start: given(starts, names.start),
    actions: names.actions.map((name) => given(actions, name)),
  };
}

export async function violationOf<History>(
  { oracle, driver }: { oracle: Oracle<History>; driver: Driver<History> },
  history: History,
): Promise<{ violation: Violation | null; observed: Observation[] }> {
  const observed = await traceOf(driver, history);
  const violation = check(oracle, {
    expected: oracle.model(history),
    observed,
  });
  return { violation, observed };
}

function encoded(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown) => encoded(item)).join()}]`;
  }
  if (typeof value !== "object" || value === null) {
    return Object.is(value, -0) ? "-0" : String(value);
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error("A state key holds only plain objects, arrays and values");
  }
  return `{${Object.entries(value)
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([name, item]) => `${JSON.stringify(name)}:${encoded(item)}`)
    .join()}}`;
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "object" && Object.keys(value).length === 0)
  );
}

function keyOf<History>(
  state: ExhaustiveState<History>,
  { history, observed }: { history: History; observed: Observation[] },
): string {
  const seen = state.observed(observed);
  if (isEmpty(seen)) {
    throw new Error("The state key observes nothing of the real subject");
  }
  return createHash("sha256")
    .update(encoded([state.model(history), seen]))
    .digest("base64");
}

class Explorer<History, Start, Action> {
  readonly #subject: Subject<History, Start, Action>;
  readonly #settings: Settings;
  readonly #actions: readonly string[];
  readonly #state: ExhaustiveState<History> | null;
  readonly #seen = new Set<string>();
  readonly #started: number;
  readonly #depths: DepthCount[] = [];
  readonly #known: readonly KnownFailure[];
  readonly #meetings = new Map<
    KnownFailure,
    { met: number; others: NamedSequence[] }
  >();
  readonly #broken = new Set<string>();
  #frontier: Path[] = [];
  #current: DepthCount;
  #depthStarted: number;
  #histories = 0;
  #pruned = 0;

  public constructor(
    subject: Subject<History, Start, Action>,
    settings: Settings,
  ) {
    this.#subject = subject;
    this.#settings = settings;
    this.#actions = Object.keys(subject.exhaustive.actions);
    this.#state = settings.prunes ? subject.exhaustive.state : null;
    this.#known = settings.known ?? [];
    this.#started = settings.now();
    this.#depthStarted = this.#started;
    this.#current = { depth: 0, histories: 0, pruned: 0, milliseconds: 0 };
  }

  public async run(): Promise<Exploration> {
    for (let depth = 0; ; depth += 1) {
      const { limits, now, onDepth } = this.#settings;
      if (limits.depth !== null && depth > limits.depth) {
        return this.#report("depth", null);
      }
      this.#depthStarted = now();
      this.#current = { depth, histories: 0, pruned: 0, milliseconds: 0 };
      const paths = this.#pathsAt(depth, this.#frontier);
      this.#frontier = [];
      for (const path of paths) {
        const limit = this.#limitReached();
        if (limit !== null) return this.#report(limit, null);
        const failure = await this.#play(path);
        if (failure !== null) return this.#report("failure", failure);
      }
      if (this.#current.histories === 0) {
        return this.#report(
          this.#state === null ? "no sequence left" : "every state seen",
          null,
        );
      }
      this.#depths.push(this.#timed());
      this.#current = { ...this.#current, histories: 0 };
      await onDepth(this.#report(null, null));
    }
  }

  #limitReached(): Stop | null {
    const { limits, now } = this.#settings;
    if (limits.histories !== null && this.#histories >= limits.histories) {
      return "histories";
    }
    return limits.milliseconds !== null &&
      now() - this.#started >= limits.milliseconds
      ? "time"
      : null;
  }

  async #play(path: Path): Promise<ExhaustiveFailure | null> {
    const history = this.#historyOf(path);
    const { violation, observed } = await violationOf(this.#subject, history);
    this.#histories += 1;
    this.#current.histories += 1;
    if (this.#histories % HISTORIES_BETWEEN_BREATHS === 0) await setImmediate();
    if (violation !== null) {
      return this.#isKnown(path, violation)
        ? null
        : this.#failureOf(path, violation);
    }
    if (this.#state === null) return null;
    const key = keyOf(this.#state, { history, observed });
    if (this.#seen.has(key)) {
      this.#pruned += 1;
      this.#current.pruned += 1;
    } else {
      this.#seen.add(key);
      this.#frontier.push(path);
    }
    return null;
  }

  #isKnown(path: Path, violation: Violation): boolean {
    if (this.#known.length === 0) return false;
    const names = namesOf(path);
    const known = this.#known.find(
      ({ law, actions }) =>
        law === violation.law.id && holdsInOrder(names.actions, actions),
    );
    if (known === undefined) return false;
    const meeting = this.#meetings.get(known) ?? { met: 0, others: [] };
    meeting.met += 1;
    const isItself =
      names.start === known.start &&
      names.actions.length === known.actions.length;
    if (!isItself && meeting.others.length < OTHERS_KEPT) {
      meeting.others.push(names);
    }
    this.#meetings.set(known, meeting);
    this.#broken.add(JSON.stringify(names));
    return true;
  }

  async #failureOf(
    path: Path,
    violation: Violation,
  ): Promise<ExhaustiveFailure> {
    let broken = 0;
    for (let replay = 0; replay < REPLAYS; replay += 1) {
      const again = await violationOf(this.#subject, this.#historyOf(path));
      if (again.violation !== null) broken += 1;
    }
    return { ...namesOf(path), violation, replays: { run: REPLAYS, broken } };
  }

  #historyOf(path: Path): History {
    const { exhaustive } = this.#subject;
    return exhaustive.history(sequenceOf(exhaustive, namesOf(path)));
  }

  *#pathsAt(depth: number, frontier: readonly Path[]): Generator<Path> {
    if (this.#state !== null && depth > 0) {
      for (const path of frontier) yield* this.#next(path);
      return;
    }
    for (const start of Object.keys(this.#subject.exhaustive.starts)) {
      yield* this.#below({ start, before: null, action: null }, depth);
    }
  }

  *#below(path: Path, depth: number): Generator<Path> {
    if (depth === 0) {
      yield path;
      return;
    }
    if (
      this.#broken.size > 0 &&
      this.#broken.has(JSON.stringify(namesOf(path)))
    ) {
      return;
    }
    for (const next of this.#next(path)) yield* this.#below(next, depth - 1);
  }

  *#next(before: Path): Generator<Path> {
    const { exhaustive } = this.#subject;
    for (const action of this.#actions) {
      const path = { start: before.start, before, action };
      const isAdmissible =
        exhaustive.admissible?.(sequenceOf(exhaustive, namesOf(path))) ?? true;
      if (isAdmissible) yield path;
    }
  }

  #timed(): DepthCount {
    return {
      ...this.#current,
      milliseconds: this.#settings.now() - this.#depthStarted,
    };
  }

  #statusOf(stoppedBy: Stop | null): Exploration["status"] {
    if (stoppedBy === null) return "running";
    return stoppedBy === "failure" ? "failed" : "passed";
  }

  #report(
    stoppedBy: Stop | null,
    failure: ExhaustiveFailure | null,
  ): Exploration {
    return {
      status: this.#statusOf(stoppedBy),
      stoppedBy,
      pruning: this.#state !== null,
      completedDepth: this.#depths.at(-1)?.depth ?? null,
      histories: this.#histories,
      pruned: this.#pruned,
      milliseconds: this.#settings.now() - this.#started,
      depths: [...this.#depths],
      cut: this.#current.histories === 0 ? null : this.#timed(),
      known: this.#known.map((known) => ({
        ...known,
        ...(this.#meetings.get(known) ?? { met: 0, others: [] }),
      })),
      leftOut: this.#broken.size,
      failure,
    };
  }
}

export function explore<History, Start, Action>(
  subject: Subject<History, Start, Action>,
  settings: Settings,
): Promise<Exploration> {
  return new Explorer(subject, settings).run();
}
