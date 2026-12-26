import { existsSync, readFileSync } from "node:fs";

import {
  isJsonObject,
  type JsonObject,
  objectField,
  parseJsonObject,
} from "../lib/json.mts";
import {
  holdsInOrder,
  type LawFailure,
  neverStable,
  sequenceTextOf,
} from "./law-failure.mts";
import {
  bySequence,
  type Gap,
  type Ledger,
  type Replays,
  type Seen,
} from "./night-ledger.mts";
import { REPLAYS } from "./oracle-tasks.mts";

export interface KnownFailure {
  failure: LawFailure;
  status: "open" | "gone";
  isStable: boolean;
  firstSeen: string;
  lastSeen: string;
  nights: number;
}

interface KnownGap {
  owns: string;
  firstSeen: string;
}

export interface NightState {
  version: 1;
  failures: Readonly<Record<string, KnownFailure>>;
  gaps: Readonly<Record<string, KnownGap>>;
  calibrated: Readonly<Record<string, string>>;
  judged: Readonly<Record<string, string>>;
}

type Novelty = "new" | "known" | "back";

export interface FailureEntry {
  fingerprint: string;
  novelty: Novelty;
  verdict: "stable" | "unstable" | "unconfirmed";
  replays: Replays;
  firstSeen: string;
  nights: number;
  timesMet: number;
  foundBy: string[];
  otherSequences: string[];
  failure: LawFailure;
}

export interface GapEntry extends Gap {
  novelty: "new" | "known";
  firstSeen: string;
}

export interface Verdicts {
  failures: FailureEntry[];
  gone: { fingerprint: string; known: KnownFailure }[];
  notRechecked: { fingerprint: string; known: KnownFailure; why: string }[];
  gaps: GapEntry[];
  closedGaps: number;
  state: NightState;
}

interface Night {
  ledger: Ledger;
  before: NightState;
  night: string;
}

interface Candidate {
  fingerprint: string;
  seen: Seen;
}

const NO_REPLAYS: Replays = { broken: 0, passed: 0, other: 0, problem: null };
const OTHER_SEQUENCES = 5;
const MOST_JUDGED = 10_000;

export const EMPTY_STATE: NightState = {
  version: 1,
  failures: {},
  gaps: {},
  calibrated: {},
  judged: {},
};

const FAILURE_TEXTS = [
  "oracle",
  "law",
  "statement",
  "authority",
  "checkpoint",
  "expected",
  "observed",
  "spec",
  "packageDir",
  "replay",
  "foundBy",
];

function hasTexts(value: JsonObject, names: readonly string[]): boolean {
  return names.every((name) => typeof value[name] === "string");
}

function isLawFailure(value: unknown): value is LawFailure {
  return (
    isJsonObject(value) &&
    hasTexts(value, FAILURE_TEXTS) &&
    (value.start === null || typeof value.start === "string") &&
    Array.isArray(value.actions) &&
    value.actions.every((action) => typeof action === "string")
  );
}

function isKnownFailure(value: unknown): value is KnownFailure {
  return (
    isJsonObject(value) &&
    isLawFailure(value.failure) &&
    hasTexts(value, ["status", "firstSeen", "lastSeen"]) &&
    typeof value.isStable === "boolean" &&
    typeof value.nights === "number"
  );
}

function isKnownGap(value: unknown): value is KnownGap {
  return isJsonObject(value) && hasTexts(value, ["owns", "firstSeen"]);
}

function entriesOf<Value>(
  object: JsonObject,
  isValue: (value: unknown) => value is Value,
): Record<string, Value> {
  const kept: Record<string, Value> = {};
  for (const [name, value] of Object.entries(object)) {
    if (!isValue(value)) throw new Error(`The state file holds a bad ${name}`);
    kept[name] = value;
  }
  return kept;
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

export function stateOf(file: JsonObject): NightState {
  if (file.version !== 1) {
    throw new Error("The state file is of a version this runner cannot read");
  }
  return {
    version: 1,
    failures: entriesOf(objectField(file, "failures"), isKnownFailure),
    gaps: entriesOf(objectField(file, "gaps"), isKnownGap),
    calibrated: entriesOf(objectField(file, "calibrated"), isText),
    judged:
      file.judged === undefined
        ? {}
        : entriesOf(objectField(file, "judged"), isText),
  };
}

export function readState(path: string): NightState {
  return existsSync(path)
    ? stateOf(parseJsonObject(readFileSync(path, "utf8"), path))
    : EMPTY_STATE;
}

export function openFailures(state: NightState): [string, KnownFailure][] {
  return Object.entries(state.failures).filter(
    ([, { status }]) => status === "open",
  );
}

function verdictOf(
  { broken, passed, other }: Replays,
  failure: LawFailure,
): FailureEntry["verdict"] {
  if (broken + passed + other < REPLAYS) return "unconfirmed";
  if (neverStable(failure)) return "unstable";
  if (broken > 0 && passed + other === 0) return "stable";
  return broken + passed === 0 ? "unconfirmed" : "unstable";
}

const VERDICT_RANK = { stable: 0, unstable: 1, unconfirmed: 2 };

function isExhaustive({ foundBy }: LawFailure): boolean {
  return foundBy.startsWith("exhaustive");
}

class Judge {
  readonly #night: Night;

  public constructor(night: Night) {
    this.#night = night;
  }

  public failures(): Pick<Verdicts, "failures" | "gone" | "notRechecked"> {
    const { before } = this.#night;
    const entries: FailureEntry[] = [];
    const gone: Verdicts["gone"] = [];
    const notRechecked: Verdicts["notRechecked"] = [];
    const groups = this.#groups();
    for (const [fingerprint, known] of openFailures(before)) {
      const replays = this.#replays(fingerprint);
      const isMetAgain = this.#night.ledger.failures.has(fingerprint);
      if (replays.broken > 0 || isMetAgain) {
        const met = this.#take(groups, known.failure);
        entries.push(this.#knownEntry([fingerprint, known], met));
      } else if (replays.passed >= REPLAYS && replays.other === 0) {
        gone.push({ fingerprint, known });
      } else {
        notRechecked.push({
          fingerprint,
          known,
          why: replays.problem ?? "the night ended before its replays",
        });
      }
    }
    for (const group of groups.values()) {
      while (group.length > 0) {
        const { seen } = this.#first(group);
        entries.push(this.#foundEntry(this.#take(groups, seen.failure)));
      }
    }
    return { failures: entries, gone, notRechecked };
  }

  #lawKey({ oracle, law }: LawFailure): string {
    return JSON.stringify([oracle, law]);
  }

  #replays(fingerprint: string): Replays {
    return this.#night.ledger.replays.get(fingerprint) ?? NO_REPLAYS;
  }

  #groups(): Map<string, Candidate[]> {
    const groups = new Map<string, Candidate[]>();
    for (const [fingerprint, seen] of this.#night.ledger.failures) {
      const law = this.#lawKey(seen.failure);
      groups.set(law, [...(groups.get(law) ?? []), { fingerprint, seen }]);
    }
    return groups;
  }

  #knownEntry(
    [fingerprint, known]: [string, KnownFailure],
    met: readonly Candidate[],
  ): FailureEntry {
    const replays = this.#replays(fingerprint);
    return {
      fingerprint,
      novelty: "known",
      verdict: verdictOf(replays, known.failure),
      replays,
      firstSeen: known.firstSeen,
      nights: known.nights + 1,
      ...this.#meetings(met, fingerprint),
      failure: known.failure,
    };
  }

  #first(met: readonly Candidate[]): Candidate {
    const [first] = met.toSorted(
      (left, right) =>
        this.#rank(left) - this.#rank(right) ||
        bySequence(left.seen.failure, right.seen.failure),
    );
    if (first === undefined) throw new Error("A law no failure broke");
    return first;
  }

  #take(groups: Map<string, Candidate[]>, bug: LawFailure): Candidate[] {
    const group = groups.get(this.#lawKey(bug)) ?? [];
    const isOther = ({ seen: { failure } }: Candidate): boolean =>
      isExhaustive(failure) &&
      isExhaustive(bug) &&
      !holdsInOrder(failure.actions, bug.actions);
    const taken = group.filter((one) => !isOther(one));
    group.splice(0, group.length, ...group.filter(isOther));
    return taken;
  }

  #foundEntry(met: readonly Candidate[]): FailureEntry {
    const { fingerprint, seen } = this.#first(met);
    const known = this.#night.before.failures[fingerprint] ?? null;
    const replays = this.#replays(fingerprint);
    return {
      fingerprint,
      novelty: known === null ? "new" : "back",
      verdict: verdictOf(replays, seen.failure),
      replays,
      firstSeen: known?.firstSeen ?? this.#night.night,
      nights: (known?.nights ?? 0) + 1,
      ...this.#meetings(met, fingerprint),
      failure: seen.failure,
    };
  }

  #rank({ fingerprint, seen }: Candidate): number {
    return VERDICT_RANK[verdictOf(this.#replays(fingerprint), seen.failure)];
  }

  #meetings(
    met: readonly Candidate[],
    fingerprint: string,
  ): Pick<FailureEntry, "timesMet" | "foundBy" | "otherSequences"> {
    return {
      timesMet: met.reduce((sum, { seen }) => sum + seen.times, 0),
      foundBy: [...new Set(met.flatMap(({ seen }) => seen.foundBy))],
      otherSequences: met
        .filter((one) => one.fingerprint !== fingerprint)
        .map(({ seen }) => seen.failure)
        .toSorted(bySequence)
        .slice(0, OTHER_SEQUENCES)
        .map(sequenceTextOf),
    };
  }
}

function gapsAfter({ ledger, before, night }: Night): {
  gaps: GapEntry[];
  closedGaps: number;
  known: Record<string, KnownGap>;
} {
  const gaps = [...ledger.gaps.values()].map((gap): GapEntry => {
    const known = before.gaps[gap.fingerprint] ?? null;
    return {
      ...gap,
      novelty: known === null ? "new" : "known",
      firstSeen: known?.firstSeen ?? night,
    };
  });
  const isChecked = (owns: string): boolean => {
    const check = ledger.gapChecks.get(owns);
    return check !== undefined && check.judged >= check.mutants;
  };
  const older = Object.entries(before.gaps).filter(
    ([fingerprint]) => !ledger.gaps.has(fingerprint),
  );
  const left = older.filter(
    ([fingerprint, { owns }]) =>
      !isChecked(owns) && !ledger.killed.has(fingerprint),
  );
  return {
    gaps,
    closedGaps: older.length - left.length,
    known: {
      ...Object.fromEntries(left),
      ...Object.fromEntries(
        gaps.map(({ fingerprint, owns, firstSeen }): [string, KnownGap] => [
          fingerprint,
          { owns, firstSeen },
        ]),
      ),
    },
  };
}

function judgedAfter({ ledger, before, night }: Night): NightState["judged"] {
  const tonight = [...ledger.judgedChunks];
  const earlier = Object.entries(before.judged)
    .filter(([key]) => !ledger.judgedChunks.has(key))
    .toSorted(([, left], [, right]) => right.localeCompare(left))
    .slice(0, Math.max(0, MOST_JUDGED - tonight.length));
  return Object.fromEntries([
    ...earlier,
    ...tonight.map((key) => [key, night] as const),
  ]);
}

export function judgeNight(night: Night): Verdicts {
  const judged = new Judge(night).failures();
  const { gaps, closedGaps, known } = gapsAfter(night);
  const failures: Record<string, KnownFailure> = { ...night.before.failures };
  for (const entry of judged.failures) {
    failures[entry.fingerprint] = {
      failure: entry.failure,
      status: "open",
      isStable: entry.verdict === "stable",
      firstSeen: entry.firstSeen,
      lastSeen: night.night,
      nights: entry.nights,
    };
  }
  for (const { fingerprint, known: one } of judged.gone) {
    failures[fingerprint] = { ...one, status: "gone" };
  }
  return {
    ...judged,
    gaps,
    closedGaps,
    state: {
      version: 1,
      failures,
      gaps: known,
      calibrated: {
        ...night.before.calibrated,
        ...Object.fromEntries(night.ledger.calibrated),
      },
      judged: judgedAfter(night),
    },
  };
}
