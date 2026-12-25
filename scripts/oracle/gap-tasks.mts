import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { isJsonObject, type JsonObject, stringField } from "../lib/json.mts";
import { fingerprintOf } from "./law-failure.mts";
import { mutantsOf } from "./mutants.mts";
import type { Gap, Ledger } from "./night-ledger.mts";
import {
  type FinishedRun,
  type NotRun,
  readJson,
  type Settled,
  type Task,
} from "./night-task.mts";
import type { OracleSpec } from "./oracle-specs.mts";
import { whyItBroke } from "./oracle-tasks.mts";

export interface GapChunk {
  owns: string;
  mutants: number[];
  near: string[];
  wide: string[][];
}

export interface GapPlan {
  chunks: GapChunk[];
  notRun: NotRun[];
}

interface Repo {
  repo: string;
  files: readonly string[];
  specs: readonly OracleSpec[];
}

export const GAP_KIND = "mutation gaps";

const SCRIPT = join(import.meta.dirname, "gap-check.mts");
const REPORT = "gaps.json";
const MUTANTS_AT_ONCE = 20;
const SPECS_AT_ONCE = 30;
const SLOWEST_MUTANT_SECONDS = 150;
const DECLARATIVE =
  /\.(?:types|port|module|mapper|model|schema|event|errors?|constants|dto|command|query|d)\.ts$/u;
const MODULE = /^(.*\/src\/(?:modules|libs)\/[^/]+)\//u;

function git(repo: string, args: readonly string[]): string[] {
  return execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 64 * 1024 ** 2,
  })
    .split("\0")
    .map((path) => path.trim())
    .filter((path) => path !== "");
}

export function changedFiles(repo: string, days: number): string[] {
  const since = `--since=${String(days * 24)} hours ago`;
  return [
    ...new Set([
      ...git(repo, ["log", since, "--name-only", "--format=", "-z"]),
      ...git(repo, ["diff", "HEAD", "--name-only", "-z"]),
      ...git(repo, ["ls-files", "--others", "--exclude-standard", "-z"]),
    ]),
  ];
}

function isMutable(path: string): boolean {
  return (
    !path.endsWith(".spec.ts") &&
    !path.includes("/test-utils/") &&
    !DECLARATIVE.test(path)
  );
}

function isUnitSpec(path: string): boolean {
  return path.endsWith(".spec.ts") && !path.endsWith(".perf.spec.ts");
}

function partsOf(specs: readonly string[]): string[][] {
  const count = Math.ceil(specs.length / SPECS_AT_ONCE);
  return Array.from({ length: count }, (_, part) =>
    specs.filter((_spec, index) => index % count === part),
  );
}

export function suitesFor(
  owns: string,
  { files, specs }: Pick<Repo, "files" | "specs">,
): { near: string[]; wide: string[][] } {
  const stem = `${dirname(owns)}/${basename(owns, ".ts")}`;
  const area = `${MODULE.exec(owns)?.[1] ?? dirname(owns)}/`;
  const owning = specs
    .filter((spec) => spec.owns.includes(owns))
    .map(({ path }) => path);
  const near = files.filter(
    (path) =>
      isUnitSpec(path) &&
      (path === `${stem}.spec.ts` ||
        path.startsWith(`${stem}.oracle`) ||
        owning.includes(path)),
  );
  const wide = files.filter(
    (path) => isUnitSpec(path) && path.startsWith(area) && !near.includes(path),
  );
  return { near, wide: partsOf(wide) };
}

function chunksOf(ids: readonly number[]): number[][] {
  return Array.from(
    { length: Math.ceil(ids.length / MUTANTS_AT_ONCE) },
    (_, index) =>
      ids.slice(index * MUTANTS_AT_ONCE, (index + 1) * MUTANTS_AT_ONCE),
  );
}

export function planGaps(
  changed: readonly string[],
  { repo, files, specs }: Repo,
): GapPlan {
  const plan: GapPlan = { chunks: [], notRun: [] };
  const newest = changed
    .filter((path) => files.includes(path) && isMutable(path))
    .map((path) => ({ path, at: statSync(join(repo, path)).mtimeMs }))
    .toSorted((left, right) => right.at - left.at);
  for (const { path } of newest) {
    const { near, wide } = suitesFor(path, { files, specs });
    const ids = mutantsOf(path, readFileSync(join(repo, path), "utf8")).map(
      ({ id }) => id,
    );
    if (ids.length === 0) continue;
    if (near.length === 0) {
      plan.notRun.push({
        kind: GAP_KIND,
        name: path,
        why: "no spec beside it and no oracle owns it",
      });
      continue;
    }
    for (const mutants of chunksOf(ids)) {
      plan.chunks.push({ owns: path, mutants, near, wide });
    }
  }
  return plan;
}

interface Judged {
  mutant: JsonObject;
  verdict: string;
  id: number;
}

function judgedIn(report: JsonObject | null): {
  isBaselineGreen: boolean;
  judged: Judged[];
} {
  const suites = report === null ? [] : report.suites;
  const [suite] = Array.isArray(suites) ? suites.filter(isJsonObject) : [];
  const mutants = Array.isArray(suite?.mutants)
    ? suite.mutants.filter(isJsonObject)
    : [];
  return {
    isBaselineGreen: suite !== undefined,
    judged: mutants.map((mutant) => ({
      mutant,
      verdict: stringField(mutant, "verdict") ?? "",
      id: Number(mutant.id),
    })),
  };
}

export function gapOf(
  owns: string,
  { mutant, isWide }: { mutant: JsonObject; isWide: boolean },
): Gap {
  const text = stringField(mutant, "lineText") ?? "";
  const indent = text.length - text.trimStart().length;
  const operator = stringField(mutant, "operator") ?? "";
  const original = stringField(mutant, "original") ?? "";
  const replacement = stringField(mutant, "replacement") ?? "";
  return {
    owns,
    line: Number(mutant.line),
    operator,
    original,
    replacement,
    fingerprint: fingerprintOf([
      owns,
      operator,
      original,
      replacement,
      text.trim(),
      String(Number(mutant.column) - indent),
    ]),
    checkedAgainst: isWide ? "the module's specs" : "the nearby specs",
  };
}

export class GapTasks {
  readonly #ledger: Ledger;
  readonly #repo: string;
  readonly #unfit = new Set<string>();

  public constructor(ledger: Ledger, repo: string) {
    this.#ledger = ledger;
    this.#repo = repo;
  }

  public near(chunk: GapChunk): Task | null {
    if (this.#unfit.has(chunk.owns)) {
      this.#ledger.notRun.push({
        kind: GAP_KIND,
        name: chunk.owns,
        why: "its specs fail before any mutant",
      });
      return null;
    }
    return this.#task(chunk, null);
  }

  #task(chunk: GapChunk, part: number | null): Task {
    const specs = part === null ? chunk.near : (chunk.wide[part] ?? []);
    const against =
      part === null
        ? "the nearby specs"
        : `the module's specs, part ${String(part + 1)} of ${String(chunk.wide.length)}`;
    return {
      kind: GAP_KIND,
      name: `${chunk.owns}, mutants ${String(chunk.mutants[0])} to ${String(chunk.mutants.at(-1))}, against ${against}`,
      seconds: SLOWEST_MUTANT_SECONDS,
      slack: 1,
      overtime: "hung",
      launch: ({ dir }) => ({
        file: process.execPath,
        args: [
          SCRIPT,
          "--owns",
          chunk.owns,
          "--suite",
          `specs=${specs.join(",")}`,
          "--only",
          chunk.mutants.join(","),
          "--jobs",
          "1",
          "--report",
          join(dir, REPORT),
        ],
        cwd: this.#repo,
        env: {},
      }),
      progress: (dir) => judgedIn(readJson(join(dir, REPORT))).judged.length,
      finished: (run) => this.#judged(run, { chunk, part }),
    };
  }

  #judged(
    run: FinishedRun,
    { chunk, part }: { chunk: GapChunk; part: number | null },
  ): Settled {
    if (run.ending === "stopped for memory") {
      return { followUps: [], keepsFolder: false };
    }
    const { isBaselineGreen, judged } = judgedIn(
      readJson(join(run.dir, REPORT)),
    );
    const survivors = judged.filter(({ verdict }) => verdict === "SURVIVED");
    const isNear = part === null;
    const next = isNear ? 0 : part + 1;
    const isWide = !isNear && next === chunk.wide.length;
    if (isNear) this.#count(chunk.owns, judged);
    else this.#confirm(chunk.owns, judged);
    for (const { mutant } of survivors) {
      const gap = gapOf(chunk.owns, { mutant, isWide });
      this.#ledger.gaps.set(gap.fingerprint, gap);
    }
    const isBroken =
      run.ending !== "night over" && (run.code !== 0 || !isBaselineGreen);
    if (isBroken && isNear && !isBaselineGreen) this.#unfit.add(chunk.owns);
    if (isBroken) this.#report(run, { owns: chunk.owns, isBaselineGreen });
    const isWorthWidening = survivors.length > 0 && next < chunk.wide.length;
    return {
      followUps: isWorthWidening
        ? [
            this.#task(
              { ...chunk, mutants: survivors.map(({ id }) => id) },
              next,
            ),
          ]
        : [],
      keepsFolder: isBroken,
    };
  }

  #report(
    run: FinishedRun,
    { owns, isBaselineGreen }: { owns: string; isBaselineGreen: boolean },
  ): void {
    if (run.ending === "hung") {
      this.#ledger.hung.push({
        kind: GAP_KIND,
        name: owns,
        afterSeconds: Math.round(run.milliseconds / 1000),
        completedDepth: null,
        folder: run.dir,
      });
      return;
    }
    this.#ledger.break({
      kind: GAP_KIND,
      name: owns,
      why: isBaselineGreen
        ? whyItBroke(run)
        : "its specs fail before any mutant",
      folder: run.dir,
    });
  }

  #count(owns: string, judged: readonly Judged[]): void {
    const check = this.#ledger.gapChecks.get(owns);
    if (check === undefined) return;
    check.judged += judged.length;
    check.killed += judged.filter(({ verdict }) => verdict === "killed").length;
    check.timedOut += judged.filter(
      ({ verdict }) => verdict === "timed out",
    ).length;
  }

  #confirm(owns: string, judged: readonly Judged[]): void {
    const check = this.#ledger.gapChecks.get(owns);
    for (const { mutant, verdict } of judged) {
      if (verdict === "SURVIVED") continue;
      const { fingerprint } = gapOf(owns, { mutant, isWide: true });
      if (!this.#ledger.gaps.delete(fingerprint) || check === undefined) {
        continue;
      }
      if (verdict === "killed") check.killed += 1;
      else check.timedOut += 1;
    }
  }
}
