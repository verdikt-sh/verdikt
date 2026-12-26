import { execFileSync } from "node:child_process";
import { globSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { EXHAUSTIVE_KINDS } from "./exhaustive-kinds.mts";
import { changedFiles, GAP_KIND, GapTasks, planGaps } from "./gap-tasks.mts";
import {
  type AcceptedFailure,
  ACCEPTED_FILE,
  KnownFailures,
  readAccepted,
} from "./known-failures.mts";
import { removeOldNights, stampOf } from "./night-folders.mts";
import {
  calibrationLane,
  queueLane,
  randomLane,
  Search,
} from "./night-lanes.mts";
import { Ledger } from "./night-ledger.mts";
import { type NightOptions, parseNightOptions } from "./night-options.mts";
import { type NightStatus, reportOf } from "./night-report.mts";
import { NightScheduler } from "./night-scheduler.mts";
import {
  judgeNight,
  type NightState,
  openFailures,
  readState,
} from "./night-state.mts";
import { summaryOf } from "./night-summary.mts";
import {
  type Lane,
  readJson,
  type Task,
  writeJson,
  writeText,
} from "./night-task.mts";
import { type OracleSpec, oracleSpecs, sourceFiles } from "./oracle-specs.mts";
import { OracleTasks } from "./oracle-tasks.mts";
import { isProcessEntry, readProcessTable } from "./process-table.mts";

interface NightShop {
  repo: string;
  options: NightOptions;
  ledger: Ledger;
}

const TICK_MS = 1000;
const SHARES = { calibration: 10, rounds: 55, random: 15, gaps: 20 };
const STATE_FILE = "state.json";
const LOCK_FILE = "runner.lock";

function git(repo: string, args: readonly string[]): string {
  return execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: repo,
    encoding: "utf8",
  }).trim();
}

async function takeLock(path: string): Promise<void> {
  const table = await readProcessTable();
  const holder = readJson(path);
  const isHeld =
    isProcessEntry(holder) &&
    table.some(
      ({ pid, start }) => pid === holder.pid && start === holder.start,
    );
  if (isHeld) throw new Error(`Another night writes there, see ${path}`);
  mkdirSync(dirname(path), { recursive: true });
  rmSync(path, { force: true });
  const self = table.find(({ pid }) => pid === process.pid) ?? null;
  writeFileSync(path, JSON.stringify(self), { flag: "wx" });
}

function noteMissingSuites(specs: readonly OracleSpec[], ledger: Ledger): void {
  ledger.notRun.push(
    ...EXHAUSTIVE_KINDS.flatMap(({ name, suite }) =>
      specs
        .filter(({ suites }) => !suites.includes(suite))
        .map(({ path }) => ({
          kind: name,
          name: path,
          why: `the spec declares no ${suite}`,
        })),
    ),
  );
}

function gapLane(
  files: readonly string[],
  {
    specs,
    judged,
    workshop: { repo, options, ledger },
  }: {
    specs: readonly OracleSpec[];
    judged: NightState["judged"];
    workshop: NightShop;
  },
): Lane {
  const { only, changedDays } = options;
  const changed = changedFiles(repo, changedDays).filter(
    (path) => only === null || path.includes(only),
  );
  const { chunks, notRun } = planGaps(changed, {
    repo,
    files,
    specs,
    judged,
  });
  ledger.notRun.push(...notRun);
  for (const { owns, mutants } of chunks) {
    const check = ledger.gapChecks.get(owns) ?? {
      owns,
      mutants: 0,
      judged: 0,
      killed: 0,
      timedOut: 0,
    };
    check.mutants += mutants.length;
    ledger.gapChecks.set(owns, check);
  }
  const tasks = new GapTasks(ledger, repo);
  return queueLane({
    name: GAP_KIND,
    share: SHARES.gaps,
    entries: chunks,
    toTask: (chunk) => tasks.near(chunk),
    describe: ({ owns }) => owns,
  });
}

function planNight(
  shop: NightShop,
  { before, accepted }: { before: NightState; accepted: AcceptedFailure[] },
): { first: Task[]; stages: Lane[][] } {
  const { repo, options, ledger } = shop;
  const files = sourceFiles(repo);
  const every = oracleSpecs(repo, files);
  const specs = every.filter(
    ({ path }) => options.only === null || path.includes(options.only),
  );
  if (specs.length === 0) throw new Error("No oracle spec to run");
  const open = openFailures(before);
  const known = new KnownFailures(ledger, {
    before: open.map(([, { failure }]) => failure),
    accepted,
  });
  const tasks = new OracleTasks(ledger, { repo, known });
  const workshop = {
    ledger,
    tasks,
    nightSeconds: (options.endsAt - Date.now()) / 1000,
    workers: options.workers,
  };
  const search = new Search(specs, workshop);
  noteMissingSuites(specs, ledger);
  return {
    first: [
      ...[...new Set(specs.map(({ packageDir }) => packageDir))].map((dir) =>
        tasks.typecheck(relative(repo, join(dir, "tsconfig.json"))),
      ),
      ...open.flatMap(([fingerprint, { failure }]) => {
        ledger.expectReplays(fingerprint);
        return tasks.replays(fingerprint, failure);
      }),
    ],
    stages: [
      [search.firstPass()],
      [
        search.rounds(SHARES.rounds),
        randomLane(specs, { share: SHARES.random, workshop }),
        gapLane(files, {
          specs: every,
          judged: before.judged,
          workshop: shop,
        }),
        calibrationLane(specs, {
          share: SHARES.calibration,
          passed: before.calibrated,
          workshop,
        }),
      ],
    ],
  };
}

async function runNight(repo: string, options: NightOptions): Promise<string> {
  const started = new Date();
  const night = stampOf(started);
  const folder = join(options.out, night);
  const statePath = join(options.out, STATE_FILE);
  const before = readState(statePath);
  const ledger = new Ledger();
  const accepted = readAccepted(
    repo,
    globSync(`{packages,apps}/*/${ACCEPTED_FILE}`, { cwd: repo }),
  );
  const plan = planNight({ repo, options, ledger }, { before, accepted });
  const commit = git(repo, ["rev-parse", "--short", "HEAD"]);
  const changed = git(repo, ["status", "--porcelain"]).split("\n");
  const write = (status: NightStatus): void => {
    const verdicts = judgeNight({ ledger, before, night });
    const report = reportOf({
      facts: {
        status,
        night,
        startedAt: started.toISOString(),
        endsAt: new Date(options.endsAt).toISOString(),
        updatedAt: new Date().toISOString(),
        commit,
        changedFiles: changed.filter((line) => line !== "").length,
        workers: options.workers,
        heapMegabytes: options.heapMegabytes,
        folder,
      },
      ledger,
      verdicts,
      accepted,
      memory: scheduler.memory,
      notRun: scheduler.notRun,
    });
    writeJson(join(folder, "report.json"), report);
    writeText(join(folder, "summary.md"), summaryOf(report));
    writeJson(statePath, verdicts.state);
  };
  const scheduler = new NightScheduler({
    ...plan,
    limits: { ...options, tickMs: TICK_MS },
    endsAt: options.endsAt,
    runsDir: join(folder, "runs"),
    onChange: () => {
      write("running");
    },
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      scheduler.stop();
    });
  }
  write("running");
  const { isInterrupted } = await scheduler.run();
  write(isInterrupted ? "interrupted" : "finished");
  return join(folder, "summary.md");
}

async function main(): Promise<void> {
  const repo = resolve(import.meta.dirname, "../..");
  const options = parseNightOptions(process.argv.slice(2), {
    now: new Date(),
    repo,
  });
  const lockPath = join(options.out, LOCK_FILE);
  await takeLock(lockPath);
  try {
    removeOldNights(options.out, new Date());
    console.log(await runNight(repo, options));
  } finally {
    rmSync(lockPath, { force: true });
  }
}

if (process.argv[1] === import.meta.filename) await main();
