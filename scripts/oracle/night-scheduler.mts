import { type ChildProcess, spawn } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type Ending,
  type Launch,
  LOG_FILE,
  type Lane,
  type NotRun,
  type Task,
  writeJson,
} from "./night-task.mts";
import {
  killOwned,
  ownedProcesses,
  type ProcessEntry,
  readProcessTable,
} from "./process-table.mts";
import { type Reaper, startReaper } from "./reaper.mts";

export interface Limits {
  workers: number;
  memoryBytes: number;
  heapMegabytes: number;
  graceSeconds: number;
  tickMs: number;
}

export interface MemoryUse {
  limitBytes: number;
  peakBytes: number;
  pauses: number;
  stopped: string[];
}

interface NightPlan {
  first: readonly Task[];
  stages: readonly (readonly Lane[])[];
  limits: Limits;
  endsAt: number;
  runsDir: string;
  onChange: () => void;
}

interface Next {
  task: Task;
  lane: Lane | null;
}

interface Job {
  task: Task;
  lane: Lane | null;
  child: ChildProcess;
  dir: string;
  scratch: string;
  seconds: number;
  startedAt: number;
  awakeMs: number;
  quietMs: number;
  progress: number;
  known: ProcessEntry[];
  peakBytes: number;
  exit: { code: number | null } | null;
}

const LAST_START_SECONDS = 3;
const SECOND_MS = 1000;
const LONGEST_TICKS = 10;
const RESUME_SHARE = 0.8;
const FAR_OVER_SHARE = 1.2;
const YOUNG_MS = 5000;
const YOUNG_BYTES = 400 * 1024 ** 2;
const CALM_MS = 60_000;
const NIGHT_OVER = "the night ended first";
const OUT_OF_HEAP = /JavaScript heap out of memory|ERR_WORKER_OUT_OF_MEMORY/u;
const DROPPED_VARIABLES =
  /^(?:VERDIKT_ORACLE_|FORCE_COLOR$|NODE_TEST_CONTEXT$)/u;

function inherited(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined || DROPPED_VARIABLES.test(name)
        ? []
        : [[name, value]],
    ),
  );
}

function sizeOf(entries: readonly ProcessEntry[]): number {
  return entries.reduce((sum, { rssBytes }) => sum + rssBytes, 0);
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .slice(0, 60);
}

export class NightScheduler {
  public readonly memory: MemoryUse;
  public readonly notRun: NotRun[] = [];
  readonly #plan: NightPlan;
  readonly #urgent: Task[];
  readonly #spent = new Map<Lane, number>();
  readonly #scratch: string;
  readonly #reaper: Reaper;
  readonly #stoppedForMemory = new Set<Task>();
  #jobs: Job[] = [];
  #slots: number;
  #launched = 0;
  #isOver = false;
  #isStopped = false;
  #calmSince = 0;

  public constructor(plan: NightPlan) {
    this.#plan = plan;
    this.#urgent = [...plan.first];
    this.#slots = plan.limits.workers;
    this.#scratch = mkdtempSync(join(realpathSync(tmpdir()), "vo-"));
    this.#reaper = startReaper(this.#scratch);
    this.memory = {
      limitBytes: plan.limits.memoryBytes,
      peakBytes: 0,
      pauses: 0,
      stopped: [],
    };
  }

  public stop(): void {
    this.#isStopped = true;
  }

  public async run(): Promise<{ isInterrupted: boolean }> {
    const { endsAt, limits } = this.#plan;
    let before = Date.now();
    try {
      while (!this.#isStopped && Date.now() < endsAt) {
        await this.#sample();
        const elapsed = Date.now() - before;
        before = Date.now();
        await this.#settle(Math.min(elapsed, LONGEST_TICKS * limits.tickMs));
        await this.#keepWithinMemory();
        await this.#fill();
        if (this.#jobs.length === 0) break;
        await sleep(limits.tickMs);
      }
      return { isInterrupted: this.#isStopped };
    } finally {
      await this.#close();
    }
  }

  async #sample(): Promise<void> {
    const table = await readProcessTable();
    for (const job of this.#jobs) {
      const root = table.find(
        ({ pid }) => job.exit === null && pid === job.child.pid,
      );
      job.known = ownedProcesses(
        [...job.known, ...(root === undefined ? [] : [root])],
        table,
      );
      job.peakBytes = Math.max(job.peakBytes, sizeOf(job.known));
    }
    this.memory.peakBytes = Math.max(this.memory.peakBytes, this.#used());
    this.#reaper.watch(this.#jobs.flatMap(({ known }) => known));
  }

  #used(): number {
    return this.#jobs.reduce((sum, { known }) => sum + sizeOf(known), 0);
  }

  async #settle(elapsed: number): Promise<void> {
    for (const job of this.#jobs) {
      job.awakeMs += elapsed;
      job.quietMs += elapsed;
      if (job.exit !== null) await this.#finish(job, "exited");
      else if (this.#isOvertime(job)) {
        await this.#finish(job, job.task.overtime);
      }
    }
  }

  #isOvertime(job: Job): boolean {
    const { task, quietMs, seconds, dir } = job;
    const { graceSeconds } = this.#plan.limits;
    const grace = task.overtime === "cut" ? 0 : graceSeconds;
    const limit = seconds * task.slack + grace;
    if (quietMs < limit * SECOND_MS) return false;
    const progress = task.progress(dir);
    if (progress <= job.progress) return true;
    job.progress = progress;
    job.quietMs = 0;
    return false;
  }

  async #keepWithinMemory(): Promise<void> {
    const { memoryBytes, workers } = this.#plan.limits;
    const used = this.#used();
    if (used <= memoryBytes) {
      const isCalm =
        used < RESUME_SHARE * memoryBytes &&
        Date.now() - this.#calmSince > CALM_MS;
      if (this.#slots < workers && isCalm) {
        this.#slots += 1;
        this.#calmSince = Date.now();
      }
      return;
    }
    this.#calmSince = Date.now();
    if (this.#slots > 0) {
      this.memory.pauses += 1;
      this.#slots = 0;
      if (used <= FAR_OVER_SHARE * memoryBytes) return;
    }
    const youngest = this.#jobs.at(-1);
    if (youngest === undefined) return;
    this.memory.stopped.push(`${youngest.task.kind}: ${youngest.task.name}`);
    await this.#finish(youngest, "stopped for memory");
  }

  async #fill(): Promise<void> {
    const { memoryBytes } = this.#plan.limits;
    if (this.#slots === 0 && this.#used() < RESUME_SHARE * memoryBytes) {
      this.#slots = Math.max(1, this.#jobs.length);
    }
    while (this.#hasRoom() && !this.#isStopped) {
      const left = (this.#plan.endsAt - Date.now()) / SECOND_MS;
      if (left < LAST_START_SECONDS) return;
      const urgent = this.#urgent.shift() ?? null;
      const next =
        urgent === null
          ? this.#nextOfLanes(left)
          : { task: urgent, lane: null };
      if (next === null) return;
      this.#start(
        next,
        Math.max(1, Math.floor(Math.min(next.task.seconds, left - 2))),
      );
      await this.#sample();
    }
  }

  #hasRoom(): boolean {
    if (this.#jobs.length === 0) return this.#slots > 0;
    const expected = this.#jobs.reduce((sum, { known, awakeMs }) => {
      const size = sizeOf(known);
      return sum + (awakeMs < YOUNG_MS ? Math.max(size, YOUNG_BYTES) : size);
    }, YOUNG_BYTES);
    return (
      this.#jobs.length < this.#slots &&
      expected <= this.#plan.limits.memoryBytes
    );
  }

  #nextOfLanes(seconds: number): Next | null {
    const debt = (lane: Lane): number =>
      (this.#spent.get(lane) ?? 0) / lane.share;
    for (const stage of this.#plan.stages) {
      const poorest = stage.toSorted((left, right) => debt(left) - debt(right));
      for (const lane of poorest) {
        const task = lane.next({ seconds });
        if (task !== null) return { task, lane };
      }
    }
    return null;
  }

  #charge(lane: Lane | null, seconds: number): void {
    if (lane === null) return;
    this.#spent.set(lane, (this.#spent.get(lane) ?? 0) + seconds);
  }

  #start({ task, lane }: Next, seconds: number): void {
    this.#charge(lane, seconds);
    this.#launched += 1;
    const id = String(this.#launched).padStart(5, "0");
    const dir = join(this.#plan.runsDir, `${id}-${slug(task.kind)}`);
    const scratch = join(this.#scratch, String(this.#launched));
    mkdirSync(dir, { recursive: true });
    mkdirSync(scratch, { recursive: true });
    const launch = task.launch({ dir, seconds });
    writeJson(join(dir, "run.json"), {
      kind: task.kind,
      name: task.name,
      seconds,
      startedAt: new Date().toISOString(),
      ending: null,
    });
    const child = this.#spawn(launch, { dir, scratch });
    const job: Job = {
      task,
      lane,
      child,
      dir,
      scratch,
      seconds,
      startedAt: Date.now(),
      awakeMs: 0,
      quietMs: 0,
      progress: 0,
      known: [],
      peakBytes: 0,
      exit: null,
    };
    child.on("exit", (code) => {
      job.exit ??= { code };
    });
    child.on("error", () => {
      job.exit ??= { code: null };
    });
    this.#jobs.push(job);
  }

  #spawn(
    { file, args, cwd, env }: Launch,
    { dir, scratch }: { dir: string; scratch: string },
  ): ChildProcess {
    const log = openSync(join(dir, LOG_FILE), "a");
    const { NODE_OPTIONS = "", ...rest } = inherited();
    const heap = `--max-old-space-size=${String(this.#plan.limits.heapMegabytes)}`;
    try {
      return spawn(file, args, {
        cwd,
        detached: true,
        stdio: ["ignore", log, log],
        env: {
          ...rest,
          NODE_OPTIONS: `${NODE_OPTIONS} ${heap}`.trim(),
          NO_COLOR: "1",
          TMPDIR: scratch,
          VERDIKT_TEST_MAX_WORKERS: "1",
          ...env,
        },
      });
    } finally {
      closeSync(log);
    }
  }

  async #finish(job: Job, reason: Ending): Promise<void> {
    await this.#end(job);
    this.#charge(job.lane, job.awakeMs / SECOND_MS - job.seconds);
    this.#jobs = this.#jobs.filter((other) => other !== job);
    const ending =
      reason === "exited" &&
      job.exit?.code !== 0 &&
      OUT_OF_HEAP.test(readFileSync(join(job.dir, LOG_FILE), "utf8"))
        ? "out of heap"
        : reason;
    const run = {
      dir: job.dir,
      seconds: job.seconds,
      ending,
      code: job.exit?.code ?? null,
      milliseconds: job.awakeMs,
      peakBytes: job.peakBytes,
    };
    writeJson(join(job.dir, "run.json"), {
      kind: job.task.kind,
      name: job.task.name,
      startedAt: new Date(job.startedAt).toISOString(),
      ...run,
    });
    const { followUps, keepsFolder } = job.task.finished(run);
    this.#urgent.push(...followUps);
    if (!keepsFolder) rmSync(job.dir, { recursive: true, force: true });
    if (ending === "stopped for memory") this.#putBack(job.task);
    this.#plan.onChange();
  }

  #putBack(task: Task): void {
    if (!this.#stoppedForMemory.has(task)) {
      this.#stoppedForMemory.add(task);
      this.#urgent.push(task);
      return;
    }
    this.notRun.push({
      kind: task.kind,
      name: task.name,
      why: "stopped twice to stay within the memory limit",
    });
  }

  async #end(job: Job): Promise<void> {
    const isUnseen = job.exit === null && job.known.length === 0;
    const table = isUnseen ? await readProcessTable() : [];
    const survivors = await killOwned([
      ...job.known,
      ...table.filter(({ pid }) => pid === job.child.pid),
    ]);
    if (survivors.length > 0) {
      throw new Error(
        `Processes ${survivors.map((one) => String(one.pid)).join(", ")} outlive SIGKILL`,
      );
    }
    rmSync(job.scratch, { recursive: true, force: true });
  }

  async #close(): Promise<void> {
    if (this.#isOver) return;
    this.#isOver = true;
    await killOwned(this.#jobs.flatMap(({ known }) => known));
    this.notRun.push(
      ...this.#jobs.map(({ task: { kind, name } }) => ({
        kind,
        name,
        why: "cut when the night ended",
      })),
    );
    for (const job of this.#jobs) await this.#finish(job, "night over");
    this.notRun.push(
      ...this.#urgent.map(({ kind, name }) => ({
        kind,
        name,
        why: NIGHT_OVER,
      })),
      ...this.#plan.stages.flat().flatMap((lane) => lane.left()),
    );
    await this.#reaper.release();
  }
}
