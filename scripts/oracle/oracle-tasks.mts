import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative } from "node:path";
import { stripVTControlCharacters } from "node:util";

import {
  isJsonObject,
  type JsonObject,
  stringField,
  stringsField,
} from "../lib/json.mts";
import type { ExhaustiveKind } from "./exhaustive-kinds.mts";
import type { KnownFailures } from "./known-failures.mts";
import {
  failureFingerprint,
  type LawFailure,
  lawIn,
  reportedFailures,
} from "./law-failure.mts";
import type { KnownMeeting, Ledger } from "./night-ledger.mts";
import {
  type FinishedRun,
  LOG_FILE,
  readJsonFolder,
  type Settled,
  type Task,
  writeJson,
} from "./night-task.mts";
import type { OracleSpec } from "./oracle-specs.mts";
import { campaignLaunch, readResults, replayLaunch } from "./vitest-launch.mts";

export const RANDOM_SUITE = "oracleSuite";
export const REPLAYS = 3;

const RANDOM_TITLE = "holds its laws over";
const CALIBRATION_TITLE = /finds the calibration|finds by itself what breaks/u;
const SEEDS = 2 ** 31;
const REPLAY_SECONDS = 180;
const TYPECHECK_SECONDS = 600;
const RANDOM_SLACK = 3;
const LOG_TAIL = 400;
const LONGEST_TYPE_ERRORS = 2000;
const NOTHING_LEFT = new Set([
  "every state seen",
  "no sequence left",
  "every plan played",
]);
const DROPPED: Settled = { followUps: [], keepsFolder: false };

interface ExhaustiveRequest {
  kind: ExhaustiveKind;
  suite: number | null;
  seconds: number;
  onDone: (outcome: {
    milliseconds: number;
    isFinished: boolean;
    isWhole: boolean;
    hasNewFailure: boolean;
    hasProblem: boolean;
    wasStopped: boolean;
  }) => void;
}

interface CalibrationRequest {
  seconds: number;
  onDone: (outcome: { milliseconds: number; isPassed: boolean }) => void;
}

interface RandomRequest {
  runs: number;
  seconds: number;
  onDone: (outcome: { milliseconds: number; hasProblem: boolean }) => void;
}

interface Named {
  spec: OracleSpec;
  kind: string;
}

type Judged = Settled & { hasProblem: boolean; hasNewFailure: boolean };

function numberIn(object: JsonObject, name: string): number | null {
  const value = object[name];
  return typeof value === "number" ? value : null;
}

function logOf(dir: string): string {
  try {
    return stripVTControlCharacters(
      readFileSync(join(dir, LOG_FILE), "utf8"),
    ).trim();
  } catch {
    return "";
  }
}

export function whyItBroke({ dir, ending, code }: FinishedRun): string {
  if (ending === "out of heap") return "ran out of its heap";
  const failed = readResults(dir)?.failed[0];
  const message = stripVTControlCharacters(failed?.message ?? "")
    .split("\n    at ")[0]
    ?.trim();
  if (failed !== undefined) return `${failed.title}: ${message ?? ""}`;
  return `left with code ${String(code)}: ${logOf(dir).slice(-LOG_TAIL)}`;
}

function wasStopped({ ending }: FinishedRun): boolean {
  return ending === "night over" || ending === "stopped for memory";
}

function reportsOf(dir: string): JsonObject[] {
  return readJsonFolder(join(dir, "reports"));
}

function hasNothingLeft(report: JsonObject): boolean {
  return NOTHING_LEFT.has(stringField(report, "stoppedBy") ?? "");
}

function knownIn(report: JsonObject): KnownMeeting[] {
  const known = Array.isArray(report.known) ? report.known : [];
  return known.filter(isJsonObject).map((one) => ({
    law: stringField(one, "law") ?? "",
    start: stringField(one, "start"),
    actions: stringsField(one, "actions"),
    met: numberIn(one, "met") ?? 0,
  }));
}

function leftOutOf(report: JsonObject): number {
  const failures = Array.isArray(report.failures) ? report.failures : [];
  return failures
    .filter(isJsonObject)
    .reduce(
      (sum, failure) => sum + (numberIn(failure, "met") ?? 1),
      numberIn(report, "leftOut") ?? 0,
    );
}

export class OracleTasks {
  readonly #ledger: Ledger;
  readonly #repo: string;
  readonly #known: KnownFailures;

  public constructor(
    ledger: Ledger,
    { repo, known }: { repo: string; known: KnownFailures },
  ) {
    this.#ledger = ledger;
    this.#repo = repo;
    this.#known = known;
  }

  public exhaustive(
    spec: OracleSpec,
    { kind, suite, seconds, onDone }: ExhaustiveRequest,
  ): Task {
    const name = basename(spec.path, ".spec.ts");
    return {
      kind: kind.name,
      name: suite === null ? name : `${name} #${String(suite)}`,
      seconds,
      slack: 1,
      overtime: "hung",
      launch: (place) => {
        const known = join(place.dir, "known.json");
        writeJson(known, this.#known.sequences());
        return campaignLaunch({
          ...spec,
          spec: spec.file,
          title: kind.title,
          dir: place.dir,
          env: {
            ...kind.env,
            VERDIKT_ORACLE_SECONDS: String(place.seconds),
            VERDIKT_ORACLE_REPORT_DIR: join(place.dir, "reports"),
            VERDIKT_ORACLE_KNOWN: known,
            ...(suite === null ? {} : { VERDIKT_ORACLE_SUITE: String(suite) }),
          },
        });
      },
      progress: (dir) =>
        reportsOf(dir).filter(({ stoppedBy }) => stoppedBy !== null).length,
      finished: (run) => {
        const reports = reportsOf(run.dir);
        const judged = this.#explored(run, { spec, kind: kind.name });
        onDone({
          milliseconds: run.milliseconds,
          isFinished: reports.length > 0 && reports.every(hasNothingLeft),
          isWhole:
            reports.length > 0 &&
            reports.every(({ pruning }) => pruning === false),
          hasNewFailure: judged.hasNewFailure,
          hasProblem: judged.hasProblem,
          wasStopped: wasStopped(run),
        });
        return judged;
      },
    };
  }

  public calibration(
    spec: OracleSpec,
    { seconds, onDone }: CalibrationRequest,
  ): Task {
    return {
      kind: "calibration",
      name: basename(spec.path, ".spec.ts"),
      seconds,
      slack: 1,
      overtime: "cut",
      launch: ({ dir }) =>
        campaignLaunch({
          ...spec,
          spec: spec.file,
          title: CALIBRATION_TITLE.source,
          dir,
          env: { VERDIKT_ORACLE_EXHAUSTIVE: "1" },
        }),
      progress: () => 0,
      finished: (run) => {
        const state = this.#calibrated(run, spec);
        onDone({
          milliseconds: run.milliseconds,
          isPassed: state === "passed",
        });
        return { followUps: [], keepsFolder: state === "broken" };
      },
    };
  }

  public random(
    spec: OracleSpec,
    { runs, seconds, onDone }: RandomRequest,
  ): Task {
    const seed = randomInt(SEEDS);
    return {
      kind: "random",
      name: `${basename(spec.path, ".spec.ts")}, seed ${String(seed)}, ${String(runs)} runs`,
      seconds,
      slack: RANDOM_SLACK,
      overtime: "hung",
      launch: ({ dir }) =>
        campaignLaunch({
          ...spec,
          spec: spec.file,
          title: RANDOM_TITLE,
          dir,
          env: {
            VERDIKT_ORACLE_SEED: String(seed),
            VERDIKT_ORACLE_RUNS: String(runs),
            VERDIKT_ORACLE_REPORT_DIR: join(dir, "reports"),
            VERDIKT_ORACLE_KNOWN_LAWS: this.#known.lawsOf(spec.path).join(","),
          },
        }),
      progress: () => 0,
      finished: (run) => {
        if (wasStopped(run)) return DROPPED;
        const judged = this.#sampled(run, { spec, kind: "random" });
        this.#ledger.randomRun(spec.path, {
          seed,
          runs,
          passed: !judged.keepsFolder,
        });
        onDone({
          milliseconds: run.milliseconds,
          hasProblem: judged.hasProblem,
        });
        return judged;
      },
    };
  }

  public replays(
    fingerprint: string,
    failure: Pick<LawFailure, "oracle" | "law" | "replay" | "packageDir">,
  ): Task[] {
    const packageDir = join(this.#repo, failure.packageDir);
    return Array.from({ length: REPLAYS }, (): Task => ({
      kind: "replay",
      name: `${fingerprint} ${failure.oracle}`,
      seconds: REPLAY_SECONDS,
      slack: 1,
      overtime: "hung",
      launch: ({ dir }) =>
        replayLaunch({ replay: failure.replay, packageDir }, dir),
      progress: () => 0,
      finished: (run) => {
        if (wasStopped(run)) return DROPPED;
        this.#ledger.replayed(fingerprint, this.#verdict(run, failure.law));
        return DROPPED;
      },
    }));
  }

  public typecheck(project: string): Task {
    const packageDir = dirname(join(this.#repo, project));
    const { resolve } = createRequire(join(packageDir, "package.json"));
    return {
      kind: "typecheck",
      name: project,
      seconds: TYPECHECK_SECONDS,
      slack: 1,
      overtime: "hung",
      launch: () => ({
        file: process.execPath,
        args: [
          join(dirname(resolve("typescript/package.json")), "bin/tsc"),
          "--noEmit",
          "-p",
          basename(project),
        ],
        cwd: packageDir,
        env: {},
      }),
      progress: () => 0,
      finished: (run) => {
        if (wasStopped(run) || run.code === 0) return DROPPED;
        const errors = logOf(run.dir).slice(0, LONGEST_TYPE_ERRORS);
        this.#ledger.break({
          kind: "typecheck",
          name: project,
          why: run.ending === "exited" ? errors : whyItBroke(run),
          folder: run.dir,
        });
        return { followUps: [], keepsFolder: true };
      },
    };
  }

  #verdict(
    run: FinishedRun,
    law: string,
  ): { end: "broken" | "passed" | "other"; problem: string | null } {
    const results = readResults(run.dir);
    if (run.ending !== "exited" || results === null) {
      return { end: "other", problem: `the replay ${run.ending}` };
    }
    if (results.failed.some(({ message }) => lawIn(message) === law)) {
      return { end: "broken", problem: null };
    }
    if (results.failed.length > 0) {
      return { end: "other", problem: whyItBroke(run) };
    }
    return results.passed > 0
      ? { end: "passed", problem: null }
      : { end: "other", problem: "no test answers to the replay any more" };
  }

  #calibrated(
    run: FinishedRun,
    spec: OracleSpec,
  ): "passed" | "broken" | "cut" | "stopped" {
    if (wasStopped(run)) return "stopped";
    const cut = (why: string): "cut" => {
      this.#ledger.cutCalibrations.push({ name: spec.path, why });
      return "cut";
    };
    if (run.ending === "cut") {
      return cut(
        `not over after ${String(Math.round(run.milliseconds / 1000))} s`,
      );
    }
    const results = readResults(run.dir);
    if (results === null || results.failed.length > 0) {
      this.#broke(run, { spec, kind: "calibration" });
      return "broken";
    }
    const skipped = results.skipped.filter((title) =>
      CALIBRATION_TITLE.test(title),
    );
    return skipped.length > 0
      ? cut(`not found within its number of histories: ${skipped.join("; ")}`)
      : "passed";
  }

  #met(failures: readonly LawFailure[]): readonly Task[] {
    return failures.flatMap((failure) =>
      this.#ledger.meet(failure)
        ? this.replays(failureFingerprint(failure), failure)
        : [],
    );
  }

  #failuresIn(
    reports: readonly JsonObject[],
    { spec, kind }: Named,
  ): LawFailure[] {
    return reports.flatMap((report) =>
      reportedFailures(report, {
        packageDir: relative(this.#repo, spec.packageDir),
        foundBy: kind,
      }),
    );
  }

  #explored(run: FinishedRun, named: Named): Judged {
    const { spec, kind } = named;
    const reports = reportsOf(run.dir);
    const results = readResults(run.dir);
    if (results?.passed === 0 && results.failed.length === 0) {
      this.#ledger.notRun.push({
        kind,
        name: spec.path,
        why: "the spec has no such run",
      });
      return { ...DROPPED, hasProblem: true, hasNewFailure: false };
    }
    for (const report of reports) this.#cover(report, { ...named, run });
    const failures = this.#failuresIn(reports, named);
    const isUnfinished =
      reports.length === 0 ||
      reports.some(({ stoppedBy }) => stoppedBy === null);
    const isHung = run.ending === "hung";
    const isBroken =
      !isHung &&
      !wasStopped(run) &&
      (isUnfinished || (run.code !== 0 && failures.length === 0));
    if (isHung) this.#hung(run, named);
    if (isBroken) this.#broke(run, named);
    const hasNewFailure = failures.some(
      (failure) => !this.#ledger.failures.has(failureFingerprint(failure)),
    );
    const isStuck = failures.length > 0 && !hasNewFailure;
    return {
      followUps: this.#met(failures),
      keepsFolder: true,
      hasNewFailure,
      hasProblem: isHung || isBroken || isStuck,
    };
  }

  #cover(
    report: JsonObject,
    { spec, kind, run }: Named & { run: FinishedRun },
  ): void {
    this.#ledger.cover({
      kind,
      oracle: stringField(report, "oracle") ?? spec.path,
      spec: spec.path,
      isPruned: report.pruning === true,
      completedDepth: numberIn(report, "completedDepth"),
      depthUnit: report.kind === "service" ? "change" : "action",
      notControlled: stringsField(report, "uncontrolled"),
      isEverySequenceSeen: hasNothingLeft(report),
      leftOut: leftOutOf(report),
      known: knownIn(report).filter(({ met }) => met > 0),
      histories: numberIn(report, "histories") ?? 0,
      seconds: Math.round((numberIn(report, "milliseconds") ?? 0) / 1000),
      stoppedBy: stringField(report, "stoppedBy") ?? run.ending,
      peakBytes: run.peakBytes,
    });
  }

  #sampled(run: FinishedRun, named: Named): Judged {
    if (run.ending === "hung") {
      this.#hung(run, named);
      return {
        followUps: [],
        keepsFolder: true,
        hasProblem: true,
        hasNewFailure: false,
      };
    }
    const reports = reportsOf(run.dir);
    if (run.code === 0 && reports.length > 0) {
      return { ...DROPPED, hasProblem: false, hasNewFailure: false };
    }
    const failures = this.#failuresIn(reports, named);
    if (failures.length === 0) this.#broke(run, named);
    return {
      followUps: this.#met(failures),
      keepsFolder: true,
      hasProblem: failures.length === 0,
      hasNewFailure: failures.length > 0,
    };
  }

  #hung(run: FinishedRun, { spec, kind }: Named): void {
    const depths = reportsOf(run.dir)
      .filter(({ stoppedBy }) => stoppedBy === null)
      .map((report) => numberIn(report, "completedDepth"));
    this.#ledger.hung.push({
      kind,
      name: spec.path,
      afterSeconds: Math.round(run.milliseconds / 1000),
      completedDepth: depths[0] ?? null,
      folder: run.dir,
    });
  }

  #broke(run: FinishedRun, { spec, kind }: Named): void {
    this.#ledger.break({
      kind,
      name: spec.path,
      why: whyItBroke(run),
      folder: run.dir,
    });
  }
}
