import { EXHAUSTIVE_KINDS, type ExhaustiveKind } from "./exhaustive-kinds.mts";
import type { Ledger } from "./night-ledger.mts";
import type { Lane, NotRun, Task } from "./night-task.mts";
import { calibrationKey, type OracleSpec } from "./oracle-specs.mts";
import { type OracleTasks, RANDOM_SUITE } from "./oracle-tasks.mts";

export interface Workshop {
  ledger: Ledger;
  tasks: OracleTasks;
  nightSeconds: number;
  workers: number;
}

interface Item {
  spec: OracleSpec;
  kind: ExhaustiveKind;
  suite: number | null;
  spent: number;
  last: number;
  problems: number;
  isRunning: boolean;
  isOver: boolean;
}

interface Pace {
  spec: OracleSpec;
  runs: number;
  problems: number;
  isStarted: boolean;
}

interface Queue<Entry> {
  name: string;
  share: number;
  entries: readonly Entry[];
  toTask: (entry: Entry) => Task | null;
  describe: (entry: Entry) => string;
}

const NIGHT_OVER = "the night ended first";
const FIRST_PASS_PART = 0.25;
const SHORTEST_FIRST_PASS = 10;
const LONGEST_FIRST_PASS = 60;
const LONGEST_ROUND = 4 * 3600;
const WORTH_AGAIN = 1.5;
const LONGER_EACH_ROUND = 3;
const MARGIN_SECONDS = 10;
const PROBLEMS_BEFORE_RETIRING = 2;
const FIRST_RUNS = 40;
const MOST_RUNS = 1_000_000;
const RANDOM_SECONDS = 60;
const FASTEST_GROWTH = 8;
const CALIBRATION_PART = 0.1;
const LONGEST_CALIBRATION = 900;
const SHORTEST_CALIBRATION = 15;

export function queueLane<Entry>({
  name,
  share,
  entries,
  toTask,
  describe,
}: Queue<Entry>): Lane {
  const waiting = [...entries];
  return {
    name,
    share,
    next: () => {
      while (waiting.length > 0) {
        const [entry] = waiting.splice(0, 1);
        const task = entry === undefined ? null : toTask(entry);
        if (task !== null) return task;
      }
      return null;
    },
    left: (): NotRun[] =>
      waiting.map((entry) => ({
        kind: name,
        name: describe(entry),
        why: NIGHT_OVER,
      })),
  };
}

function itemsOf(specs: readonly OracleSpec[]): Item[] {
  return EXHAUSTIVE_KINDS.flatMap((kind) =>
    specs.flatMap((spec) => {
      const suites = spec.suites.filter((name) => name === kind.suite).length;
      return Array.from({ length: suites }, (_, index) => ({
        spec,
        kind,
        suite: suites === 1 ? null : index + 1,
        spent: 0,
        last: 0,
        problems: 0,
        isRunning: false,
        isOver: false,
      }));
    }),
  );
}

export class Search {
  readonly #workshop: Workshop;
  readonly #items: Item[];
  readonly #unit: number;

  public constructor(specs: readonly OracleSpec[], workshop: Workshop) {
    this.#workshop = workshop;
    this.#items = itemsOf(specs);
    const { nightSeconds, workers } = workshop;
    const weight = this.#items
      .filter(({ kind }) => kind.isInFirstPass)
      .reduce((sum, { kind }) => sum + kind.weight, 0);
    this.#unit = Math.min(
      LONGEST_FIRST_PASS,
      Math.max(
        SHORTEST_FIRST_PASS,
        (FIRST_PASS_PART * nightSeconds * workers) / Math.max(1, weight),
      ),
    );
  }

  public firstPass(): Lane {
    const entries = this.#items
      .filter(({ kind }) => kind.isInFirstPass)
      .toSorted((left, right) => left.kind.weight - right.kind.weight);
    return queueLane({
      name: "first pass",
      share: 1,
      entries,
      toTask: (item) => this.#play(item, this.#firstSeconds(item)),
      describe: ({ spec: { path } }) => path,
    });
  }

  public rounds(share: number): Lane {
    return {
      name: "rounds",
      share,
      next: ({ seconds }) => {
        const [item] = this.#items
          .filter((one) => this.#gains(one, seconds))
          .toSorted(
            (left, right) =>
              left.spent / left.kind.weight - right.spent / right.kind.weight,
          );
        return item === undefined
          ? null
          : this.#play(
              item,
              Math.min(this.#nextSeconds(item), seconds - MARGIN_SECONDS),
            );
      },
      left: () =>
        this.#items
          .filter(
            ({ spent, isOver, kind: { isInFirstPass } }) =>
              spent === 0 && !isOver && !isInFirstPass,
          )
          .map(({ kind, spec }) => ({
            kind: kind.name,
            name: spec.path,
            why: NIGHT_OVER,
          })),
    };
  }

  #firstSeconds({ kind }: Item): number {
    return Math.floor(this.#unit * Math.max(1, kind.weight));
  }

  #nextSeconds(item: Item): number {
    return item.last === 0
      ? this.#firstSeconds(item)
      : Math.min(LONGEST_ROUND, item.last * LONGER_EACH_ROUND);
  }

  #gains(item: Item, seconds: number): boolean {
    const reachable = Math.min(
      this.#nextSeconds(item),
      seconds - MARGIN_SECONDS,
    );
    return (
      !item.isRunning &&
      !item.isOver &&
      reachable >= SHORTEST_FIRST_PASS &&
      reachable > item.last * WORTH_AGAIN
    );
  }

  #play(item: Item, seconds: number): Task {
    item.isRunning = true;
    return this.#workshop.tasks.exhaustive(item.spec, {
      kind: item.kind,
      suite: item.suite,
      seconds: Math.floor(seconds),
      onDone: (outcome) => {
        item.isRunning = false;
        if (outcome.wasStopped) return;
        if (!outcome.hasNewFailure) item.last = seconds;
        item.spent += outcome.milliseconds / 1000;
        if (outcome.hasProblem) item.problems += 1;
        item.isOver =
          outcome.isFinished || item.problems >= PROBLEMS_BEFORE_RETIRING;
        if (item.kind.asksToPrune && outcome.isWhole) this.#coverWhole(item);
      },
    });
  }

  #coverWhole(pruned: Item): void {
    for (const item of this.#items) {
      const isTwin =
        item.spec === pruned.spec &&
        item.suite === pruned.suite &&
        item.kind.suite === pruned.kind.suite &&
        item !== pruned;
      if (!isTwin || item.isOver) continue;
      item.isOver = true;
      this.#workshop.ledger.notRun.push({
        kind: item.kind.name,
        name: item.spec.path,
        why: "the oracle has no state to prune by, so its other run skips nothing",
      });
    }
  }
}

function nextRuns(runs: number, milliseconds: number): number {
  const growth = (RANDOM_SECONDS * 1000) / Math.max(milliseconds, 1);
  return Math.max(
    1,
    Math.min(MOST_RUNS, Math.floor(runs * Math.min(FASTEST_GROWTH, growth))),
  );
}

export function randomLane(
  specs: readonly OracleSpec[],
  { share, workshop }: { share: number; workshop: Workshop },
): Lane {
  const paces = specs
    .filter(({ suites }) => suites.includes(RANDOM_SUITE))
    .map((spec): Pace => ({
      spec,
      runs: FIRST_RUNS,
      problems: 0,
      isStarted: false,
    }));
  return {
    name: "random",
    share,
    next: ({ seconds }) => {
      if (seconds < MARGIN_SECONDS) return null;
      const index = paces.findIndex(
        ({ problems }) => problems < PROBLEMS_BEFORE_RETIRING,
      );
      const [pace] = index === -1 ? [] : paces.splice(index, 1);
      if (pace === undefined) return null;
      paces.push(pace);
      pace.isStarted = true;
      const given = Math.min(RANDOM_SECONDS, seconds - MARGIN_SECONDS / 2);
      const runs = Math.max(
        1,
        Math.floor((pace.runs * given) / (2 * RANDOM_SECONDS)),
      );
      return workshop.tasks.random(pace.spec, {
        runs,
        seconds: given,
        onDone: ({ milliseconds, hasProblem }) => {
          if (hasProblem) pace.problems += 1;
          else pace.runs = nextRuns(runs, milliseconds);
        },
      });
    },
    left: () =>
      paces
        .filter(({ isStarted }) => !isStarted)
        .map(({ spec: { path } }) => ({
          kind: "random",
          name: path,
          why: NIGHT_OVER,
        })),
  };
}

export function calibrationLane(
  specs: readonly OracleSpec[],
  {
    share,
    passed,
    workshop: { tasks, ledger, nightSeconds, workers },
  }: {
    share: number;
    passed: Readonly<Record<string, string>>;
    workshop: Workshop;
  },
): Lane {
  const waiting = specs
    .filter(({ suites }) =>
      EXHAUSTIVE_KINDS.some(({ suite }) => suites.includes(suite)),
    )
    .map((spec) => ({ spec, key: calibrationKey(spec) }))
    .filter(({ spec, key }) => passed[spec.path] !== key);
  let allowed = CALIBRATION_PART * nightSeconds * workers;
  return {
    name: "calibration",
    share,
    next: ({ seconds }) => {
      const given = Math.floor(
        Math.min(LONGEST_CALIBRATION, allowed, seconds - MARGIN_SECONDS),
      );
      if (given < SHORTEST_CALIBRATION) return null;
      const [next] = waiting.splice(0, 1);
      if (next === undefined) return null;
      allowed -= given;
      return tasks.calibration(next.spec, {
        seconds: given,
        onDone: ({ milliseconds, isPassed }) => {
          allowed += Math.max(0, given - milliseconds / 1000);
          if (isPassed) ledger.calibrated.set(next.spec.path, next.key);
        },
      });
    },
    left: () =>
      waiting.map(({ spec }) => ({
        kind: "calibration",
        name: spec.path,
        why: "calibrations had their tenth of the night",
      })),
  };
}
