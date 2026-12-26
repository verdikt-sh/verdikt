import {
  failureFingerprint,
  type LawFailure,
  sequenceTextOf,
} from "./law-failure.mts";
import type { NotRun } from "./night-task.mts";

export interface Replays {
  broken: number;
  passed: number;
  other: number;
  problem: string | null;
}

export interface KnownMeeting {
  law: string;
  start: string | null;
  actions: string[];
  met: number;
}

export interface CutCalibration {
  name: string;
  why: string;
}

export interface Coverage {
  kind: string;
  oracle: string;
  spec: string;
  isPruned: boolean;
  completedDepth: number | null;
  depthUnit: "action" | "change";
  isEverySequenceSeen: boolean;
  histories: number;
  stoppedBy: string;
  notControlled: string[];
  leftOut: number;
  known: KnownMeeting[];
  seconds: number;
  peakBytes: number;
}

export interface RandomRuns {
  spec: string;
  seeds: { seed: number; runs: number; passed: boolean }[];
}

export interface Hung {
  kind: string;
  name: string;
  afterSeconds: number;
  completedDepth: number | null;
  folder: string;
}

export interface BrokenRun {
  kind: string;
  name: string;
  why: string;
  times: number;
  folder: string;
}

export interface Gap {
  owns: string;
  line: number;
  operator: string;
  original: string;
  replacement: string;
  fingerprint: string;
  checkedAgainst: "the nearby specs" | "the module's specs";
}

export interface GapCheck {
  owns: string;
  mutants: number;
  judged: number;
  killed: number;
  timedOut: number;
}

export interface Seen {
  failure: LawFailure;
  times: number;
  foundBy: string[];
}

const SEQUENCES_REPLAYED = 5;

function isDeeper(next: Coverage, before: Coverage): boolean {
  const depth = (next.completedDepth ?? -1) - (before.completedDepth ?? -1);
  return depth > 0 || (depth === 0 && next.histories >= before.histories);
}

export class Ledger {
  public readonly coverage: Coverage[] = [];
  public readonly random = new Map<string, RandomRuns>();
  public readonly hung: Hung[] = [];
  public readonly broken: BrokenRun[] = [];
  public readonly gaps = new Map<string, Gap>();
  public readonly gapChecks = new Map<string, GapCheck>();
  public readonly judgedChunks = new Set<string>();
  public readonly killed = new Set<string>();
  public readonly failures = new Map<string, Seen>();
  public readonly replays = new Map<string, Replays>();
  public readonly notRun: NotRun[] = [];
  public readonly calibrated = new Map<string, string>();
  public readonly cutCalibrations: CutCalibration[] = [];
  readonly #replaying = new Set<string>();

  public break(run: Omit<BrokenRun, "times">): void {
    const before = this.broken.find(
      ({ kind, name, why }) =>
        kind === run.kind && name === run.name && why === run.why,
    );
    if (before === undefined) this.broken.push({ ...run, times: 1 });
    else before.times += 1;
  }

  public cover(next: Coverage): void {
    const index = this.coverage.findIndex(
      ({ kind, oracle, spec }) =>
        kind === next.kind && oracle === next.oracle && spec === next.spec,
    );
    const before = this.coverage[index];
    if (before === undefined) this.coverage.push(next);
    else if (isDeeper(next, before)) this.coverage[index] = next;
  }

  public randomRun(
    spec: string,
    run: { seed: number; runs: number; passed: boolean },
  ): void {
    const entry = this.random.get(spec) ?? { spec, seeds: [] };
    entry.seeds.push(run);
    this.random.set(spec, entry);
  }

  public expectReplays(fingerprint: string): void {
    this.#replaying.add(fingerprint);
  }

  public meet(failure: LawFailure): boolean {
    const fingerprint = failureFingerprint(failure);
    const seen = this.failures.get(fingerprint);
    if (seen !== undefined) {
      seen.times += 1;
      if (!seen.foundBy.includes(failure.foundBy)) {
        seen.foundBy.push(failure.foundBy);
      }
      return false;
    }
    const alike = [...this.failures.values()].filter(
      ({ failure: { oracle, law } }) =>
        oracle === failure.oracle && law === failure.law,
    );
    this.failures.set(fingerprint, {
      failure,
      times: 1,
      foundBy: [failure.foundBy],
    });
    const isShortest = alike.every(
      ({ failure: { actions } }) => failure.actions.length < actions.length,
    );
    const isWorthReplaying =
      !this.#replaying.has(fingerprint) &&
      (alike.length < SEQUENCES_REPLAYED || isShortest);
    if (isWorthReplaying) this.expectReplays(fingerprint);
    return isWorthReplaying;
  }

  public replayed(
    fingerprint: string,
    verdict: { end: "broken" | "passed" | "other"; problem: string | null },
  ): void {
    const counts = this.replays.get(fingerprint) ?? {
      broken: 0,
      passed: 0,
      other: 0,
      problem: null,
    };
    counts[verdict.end] += 1;
    counts.problem ??= verdict.problem;
    this.replays.set(fingerprint, counts);
  }
}

export function bySequence(left: LawFailure, right: LawFailure): number {
  return (
    left.actions.length - right.actions.length ||
    sequenceTextOf(left).localeCompare(sequenceTextOf(right))
  );
}
