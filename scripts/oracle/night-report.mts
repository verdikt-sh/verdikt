import { type AcceptedFailure, isAccepted } from "./known-failures.mts";
import { sequenceTextOf } from "./law-failure.mts";
import {
  bySequence,
  type Coverage,
  type Ledger,
  type RandomRuns,
} from "./night-ledger.mts";
import type { MemoryUse } from "./night-scheduler.mts";
import type { FailureEntry, Verdicts } from "./night-state.mts";
import type { NotRun } from "./night-task.mts";

export type NightStatus = "running" | "finished" | "interrupted";

interface NightFacts {
  status: NightStatus;
  night: string;
  startedAt: string;
  endsAt: string;
  updatedAt: string;
  commit: string;
  changedFiles: number;
  workers: number;
  heapMegabytes: number;
  folder: string;
}

export interface ReportedFailure extends FailureEntry {
  alike: { fingerprint: string; novelty: string; sequence: string }[];
}

export interface NightReport extends NightFacts {
  version: 1;
  memory: MemoryUse;
  accepted: (AcceptedFailure & { met: number })[];
  bugs: ReportedFailure[];
  unstable: ReportedFailure[];
  unconfirmed: ReportedFailure[];
  gone: Verdicts["gone"];
  notRechecked: Verdicts["notRechecked"];
  coverage: Coverage[];
  random: (RandomRuns & { histories: number })[];
  cutCalibrations: Ledger["cutCalibrations"];
  hung: Ledger["hung"];
  broken: Ledger["broken"];
  gaps: Verdicts["gaps"];
  closedGaps: number;
  gapChecks: { owns: string; mutants: number; judged: number }[];
  notRun: NotRun[];
}

interface Night {
  facts: NightFacts;
  ledger: Ledger;
  verdicts: Verdicts;
  accepted: readonly AcceptedFailure[];
  memory: MemoryUse;
  notRun: readonly NotRun[];
}

const NOVELTY_RANK = { new: 0, back: 1, known: 2 };
const VERDICT_RANK = { stable: 0, unstable: 1, unconfirmed: 2 };

function distinct(notRun: readonly NotRun[]): NotRun[] {
  const kept = new Map(
    notRun.map((one) => [JSON.stringify([one.kind, one.name, one.why]), one]),
  );
  return [...kept.values()];
}

export function oncePerLaw(
  failures: readonly FailureEntry[],
): ReportedFailure[] {
  const groups = new Map<string, FailureEntry[]>();
  const ranked = failures.toSorted(
    (left, right) =>
      VERDICT_RANK[left.verdict] - VERDICT_RANK[right.verdict] ||
      NOVELTY_RANK[right.novelty] - NOVELTY_RANK[left.novelty] ||
      bySequence(left.failure, right.failure),
  );
  for (const entry of ranked) {
    const law = JSON.stringify([entry.failure.oracle, entry.failure.law]);
    groups.set(law, [...(groups.get(law) ?? []), entry]);
  }
  return [...groups.values()].flatMap(([first, ...others]) =>
    first === undefined
      ? []
      : [
          {
            ...first,
            alike: others.map(({ fingerprint, novelty, failure }) => ({
              fingerprint,
              novelty,
              sequence: sequenceTextOf(failure),
            })),
          },
        ],
  );
}

function timesMet(accepted: AcceptedFailure, { coverage }: Ledger): number {
  const wanted = sequenceTextOf(accepted);
  return coverage
    .filter(({ oracle }) => oracle === accepted.oracle)
    .flatMap(({ known }) => known)
    .filter((one) => one.law === accepted.law && sequenceTextOf(one) === wanted)
    .reduce((sum, { met }) => sum + met, 0);
}

export function reportOf({
  facts,
  ledger,
  verdicts,
  accepted,
  memory,
  notRun,
}: Night): NightReport {
  const failures = oncePerLaw(
    verdicts.failures.filter(({ failure }) => !isAccepted(failure, accepted)),
  ).toSorted(
    (left, right) => NOVELTY_RANK[left.novelty] - NOVELTY_RANK[right.novelty],
  );
  const judged = (verdict: string): ReportedFailure[] =>
    failures.filter((failure) => failure.verdict === verdict);
  return {
    version: 1,
    ...facts,
    memory,
    accepted: accepted.map((one) => ({ ...one, met: timesMet(one, ledger) })),
    bugs: judged("stable"),
    unstable: judged("unstable"),
    unconfirmed: judged("unconfirmed"),
    gone: verdicts.gone,
    notRechecked: verdicts.notRechecked,
    coverage: ledger.coverage.toSorted(
      (left, right) =>
        left.oracle.localeCompare(right.oracle) ||
        left.kind.localeCompare(right.kind),
    ),
    random: [...ledger.random.values()].map((runs) => ({
      ...runs,
      histories: runs.seeds.reduce((sum, seed) => sum + seed.runs, 0),
    })),
    cutCalibrations: ledger.cutCalibrations,
    hung: ledger.hung,
    broken: ledger.broken,
    gaps: verdicts.gaps.toSorted(
      (left, right) =>
        NOVELTY_RANK[left.novelty] - NOVELTY_RANK[right.novelty] ||
        left.owns.localeCompare(right.owns) ||
        left.line - right.line,
    ),
    closedGaps: verdicts.closedGaps,
    gapChecks: [...ledger.gapChecks.values()],
    notRun: distinct([...ledger.notRun, ...notRun]),
  };
}
