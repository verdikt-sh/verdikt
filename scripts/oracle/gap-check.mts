import { spawn } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { isJsonObject, parseJsonObject } from "../lib/json.mts";
import { applyMutant, type Mutant, mutantsOf } from "./mutants.mts";
import { writeJson } from "./night-task.mts";
import { vitestConfigOf } from "./package-vitest.mts";
import { packageDirOf, vitestOf } from "./vitest-launch.mts";

const USAGE =
  "Usage: tsx scripts/oracle/gap-check.mts --owns <file.ts> --suite <name>=<spec>[,<spec>...] [--suite ...] [--only 3,7] [--jobs 4] [--report <file.json>]";

const MUTANT_CONFIG = join(import.meta.dirname, "vitest.config.ts");

export const BASELINE_LIMIT_MS = 600_000;

const RUN_LIMIT_MS = 120_000;

const MIN_RUN_LIMIT_MS = 15_000;

const BASELINE_FACTOR = 10;

const SLOW_BASELINE_FACTOR = 3;

const OUTPUT_LINES = 40;

const UNRUN_STATUSES = new Set(["skipped", "todo"]);

const TEST_LIMIT_MS = 30_000;

interface Suite {
  name: string;
  specs: string[];
}

interface Request {
  owns: string;
  suites: Suite[];
  only: number[] | null;
  jobs: number;
  report: string | null;
}

function suiteOf(value: string): Suite {
  const [name, specs] = value.split("=");
  if (name === undefined || specs === undefined) {
    throw new Error(`--suite takes name=spec[,spec...], got ${value}`);
  }
  return { name, specs: specs.split(",").map((spec) => resolve(spec)) };
}

export function parseRequest(argv: readonly string[]): Request {
  let owns: string | null = null;
  const suites: Suite[] = [];
  let only: number[] | null = null;
  let report: string | null = null;
  let jobs = Math.max(1, Math.floor(availableParallelism() / 2));
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (value === undefined) throw new Error(USAGE);
    if (flag === "--owns") owns = resolve(value);
    else if (flag === "--suite") suites.push(suiteOf(value));
    else if (flag === "--only") only = value.split(",").map(Number);
    else if (flag === "--jobs") jobs = Number(value);
    else if (flag === "--report") report = resolve(value);
    else throw new Error(USAGE);
  }
  if (owns === null || suites.length === 0 || !(jobs >= 1)) {
    throw new Error(USAGE);
  }
  return { owns, suites, only, jobs, report };
}

function didNotPass(result: Readonly<Record<string, unknown>>): boolean {
  const assertions = result.assertionResults;
  return (
    result.status !== "passed" ||
    !Array.isArray(assertions) ||
    assertions.some(
      (assertion) =>
        !isJsonObject(assertion) ||
        (assertion.status !== "passed" &&
          !UNRUN_STATUSES.has(String(assertion.status))),
    )
  );
}

export function failedSpecsOf(json: string): Set<string> {
  const results = parseJsonObject(json, "the Vitest report").testResults;
  if (!Array.isArray(results)) return new Set();
  return new Set(
    results
      .filter(isJsonObject)
      .filter(didNotPass)
      .map((result) => String(result.name)),
  );
}

interface Bench {
  pkg: string;
  config: string;
  owns: string;
  scratch: string;
}

interface SuiteRun {
  suite: Suite;
  text: string;
  limit: number;
  label: string;
}

type Verdict = "killed" | "timed out" | "SURVIVED";

interface Outcome {
  verdict: Verdict;
  took: number;
  failed: string[];
  output: string;
}

const running = new Set<number>();

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    running.delete(pid);
  }
}

async function runSuite(
  bench: Bench,
  { suite, text, limit, label }: SuiteRun,
): Promise<Outcome> {
  const started = Date.now();
  const plan = join(bench.scratch, `${label}.plan.json`);
  const output = join(bench.scratch, `${label}.report.json`);
  const log = join(bench.scratch, `${label}.log`);
  const written = openSync(log, "w");
  writeFileSync(
    plan,
    JSON.stringify({ owns: bench.owns, config: bench.config, text }),
  );
  const child = spawn(
    process.execPath,
    [
      vitestOf(bench.pkg),
      "run",
      "--root",
      bench.pkg,
      "--config",
      MUTANT_CONFIG,
      "--project",
      "unit",
      "--bail=1",
      `--testTimeout=${String(TEST_LIMIT_MS)}`,
      `--hookTimeout=${String(2 * TEST_LIMIT_MS)}`,
      "--reporter=json",
      `--outputFile=${output}`,
      ...suite.specs.map((spec) => relative(bench.pkg, spec)),
    ],
    {
      cwd: bench.pkg,
      stdio: ["ignore", written, written],
      detached: true,
      env: { ...process.env, VERDIKT_MUTANT_PLAN: plan },
    },
  );
  closeSync(written);
  const { pid } = child;
  if (pid !== undefined) running.add(pid);
  const run = { timedOut: false };
  const timer = setTimeout(() => {
    run.timedOut = true;
    if (pid !== undefined) killGroup(pid);
  }, limit);
  const code = await new Promise<number | null>((done) => {
    child.on("close", (exit) => {
      done(exit);
    });
  });
  clearTimeout(timer);
  if (pid !== undefined) running.delete(pid);
  const took = Date.now() - started;
  const said = readFileSync(log, "utf8");
  const failed =
    !run.timedOut && existsSync(output)
      ? [...failedSpecsOf(readFileSync(output, "utf8"))]
      : null;
  for (const path of [plan, output, log]) rmSync(path, { force: true });
  if (run.timedOut) {
    return { verdict: "timed out", took, failed: [], output: said };
  }
  const passed = code === 0 && failed?.length === 0;
  return {
    verdict: passed ? "SURVIVED" : "killed",
    took,
    failed: failed ?? [],
    output: said,
  };
}

function describeMutant(mutant: Mutant, owns: string): string {
  return `#${String(mutant.id)} ${owns}:${String(mutant.line)}:${String(mutant.column)} ${mutant.operator}: ${JSON.stringify(mutant.original.slice(0, 60))} -> ${JSON.stringify(mutant.replacement.slice(0, 60))}`;
}

interface SuiteResult {
  suite: Suite;
  verdicts: Map<Mutant, Verdict>;
  spent: number;
}

function reportSuite(
  { suite, verdicts, spent }: SuiteResult,
  owns: string,
): void {
  const all = [...verdicts].toSorted(([a], [b]) => a.id - b.id);
  const survivors = all.filter(([, verdict]) => verdict === "SURVIVED");
  const timedOut = all.filter(([, verdict]) => verdict === "timed out");
  const killed = all.length - survivors.length;
  const share = Math.round((100 * killed) / Math.max(all.length, 1));
  console.log(
    `${suite.name}: kills ${String(killed)} of ${String(all.length)} mutants (${String(share)} %), ${String(survivors.length)} gaps, ${String(timedOut.length)} of the kills timed out, ${String(Math.round(spent / 1000))} s of runs`,
  );
  for (const [mutant] of survivors) {
    console.log(`  gap ${describeMutant(mutant, owns)}`);
  }
  for (const [mutant] of timedOut) {
    console.log(`  timed out ${describeMutant(mutant, owns)}`);
  }
}

function writeVerdicts(
  { owns, report }: Request,
  results: readonly SuiteResult[],
): void {
  if (report === null) return;
  const lines = readFileSync(owns, "utf8").split("\n");
  writeJson(report, {
    owns: relative(process.cwd(), owns),
    suites: results.map(({ suite, verdicts }) => ({
      name: suite.name,
      mutants: [...verdicts]
        .toSorted(([a], [b]) => a.id - b.id)
        .map(([mutant, verdict]) => ({
          ...mutant,
          verdict,
          lineText: lines[mutant.line - 1] ?? "",
        })),
    })),
  });
}

class BaselineError extends Error {
  public readonly why: string;

  public constructor(why: string, output: string) {
    super(
      `The specs before any mutant: ${why}\n${output.split("\n").slice(-OUTPUT_LINES).join("\n")}`,
    );
    this.why = why;
  }
}

export function mutantLimitOf(baselineMs: number): number {
  const roomy = Math.min(RUN_LIMIT_MS, BASELINE_FACTOR * baselineMs);
  return Math.max(MIN_RUN_LIMIT_MS, roomy, SLOW_BASELINE_FACTOR * baselineMs);
}

async function baselineLimit(
  bench: Bench,
  { suite, text }: { suite: Suite; text: string },
): Promise<number> {
  const { verdict, took, failed, output } = await runSuite(bench, {
    suite,
    text,
    limit: BASELINE_LIMIT_MS,
    label: `baseline-${suite.name}`,
  });
  if (verdict === "timed out") throw new BaselineError("too slow", output);
  if (verdict === "killed") {
    throw new BaselineError(
      `failed: ${failed.map((spec) => relative(bench.pkg, spec)).join(", ") || "no spec"}`,
      output,
    );
  }
  return mutantLimitOf(took);
}

async function main(): Promise<void> {
  const request = parseRequest(process.argv.slice(2));
  const pkg = packageDirOf(request.owns);
  const original = readFileSync(request.owns, "utf8");
  const scratch = mkdtempSync(join(tmpdir(), "verdikt-gap-check-"));
  const bench: Bench = {
    pkg,
    config: vitestConfigOf(pkg),
    owns: request.owns,
    scratch,
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      for (const pid of running) killGroup(pid);
      rmSync(scratch, { recursive: true, force: true });
      process.exit(130);
    });
  }

  const owns = relative(process.cwd(), request.owns);
  const mutants = mutantsOf(request.owns, original).filter(
    (mutant) => request.only?.includes(mutant.id) ?? true,
  );

  try {
    const started = Date.now();
    const results: SuiteResult[] = [];
    const queue: (() => Promise<void>)[] = [];
    for (const suite of request.suites) {
      const result: SuiteResult = {
        suite,
        verdicts: new Map(),
        spent: 0,
      };
      const limit = await baselineLimit(bench, { suite, text: original });
      results.push(result);
      writeVerdicts(request, results);
      console.log(
        `${suite.name}: a run past ${String(Math.round(limit / 1000))} s times out`,
      );
      for (const mutant of mutants) {
        queue.push(async () => {
          const { verdict, took } = await runSuite(bench, {
            suite,
            text: applyMutant(original, mutant),
            limit,
            label: `${suite.name}-${String(mutant.id)}`,
          });
          result.verdicts.set(mutant, verdict);
          result.spent += took;
          writeVerdicts(request, results);
        });
      }
    }
    console.log(
      `${owns}: ${String(mutants.length)} mutants, ${String(request.jobs)} runs at once`,
    );
    const work = queue.values();
    await Promise.all(
      Array.from({ length: request.jobs }, async () => {
        for (const run of work) await run();
      }),
    );
    console.log(
      `Done in ${String(Math.round((Date.now() - started) / 1000))} s.\n`,
    );
    for (const result of results) reportSuite(result, owns);
  } catch (error) {
    if (error instanceof BaselineError && request.report !== null) {
      writeJson(request.report, { owns, suites: [], baseline: error.why });
    }
    throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] === import.meta.filename) await main();
