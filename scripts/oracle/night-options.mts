import { existsSync, realpathSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

export interface NightOptions {
  endsAt: number;
  memoryBytes: number;
  workers: number;
  out: string;
  heapMegabytes: number;
  graceSeconds: number;
  changedDays: number;
  only: string | null;
}

interface Surroundings {
  now: Date;
  repo: string;
}

const USAGE = [
  "Usage: pnpm oracle:night --out <folder outside the repo> (--until 07:00 | --for 6h)",
  "  --memory <GB>     resident memory of everything it starts, 20 by default",
  "  --workers <n>     processes at once, half the cores by default",
  "  --heap <MB>       heap of one process, the memory shared by the workers, 4096 at most, by default",
  "  --grace <s>       how long a process may run past its own time before it is stopped as hung, 400 by default",
  "  --changed <days>  how far back a changed file gets the gap check, 2 by default",
  "  --only <text>     only the specs and files whose path holds this text",
].join("\n");

const GIGABYTE = 1024 ** 3;
const MEGABYTE = 1024 ** 2;
const SMALLEST_HEAP = 256;
const LARGEST_HEAP = 4096;
const UNIT_MS: Readonly<Record<string, number>> = {
  h: 3_600_000,
  m: 60_000,
  s: 1000,
};

export function durationOf(text: string): number {
  if (!/^(?:\d+[hms])+$/u.test(text)) {
    throw new Error(`--for takes a duration such as 6h or 1h30m, got ${text}`);
  }
  return [...text.matchAll(/(\d+)([hms])/gu)].reduce(
    (sum, [, amount, unit]) =>
      sum + Number(amount) * (UNIT_MS[unit ?? ""] ?? 0),
    0,
  );
}

export function nextTimeOf(text: string, now: Date): number {
  const match = /^(\d{1,2}):(\d{2})$/u.exec(text);
  const hours = Number(match?.[1]);
  const minutes = Number(match?.[2]);
  if (match === null || hours > 23 || minutes > 59) {
    throw new Error(`--until takes a time such as 07:00, got ${text}`);
  }
  const end = new Date(now);
  end.setHours(hours, minutes, 0, 0);
  if (end <= now) end.setDate(end.getDate() + 1);
  return end.getTime();
}

function positive(text: string, flag: string): number {
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${flag} takes a number above zero, got ${text}`);
  }
  return value;
}

function realPathOf(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path
    ? path
    : resolve(realPathOf(parent), relative(parent, path));
}

function isInside(folder: string, path: string): boolean {
  const steps = relative(folder, path);
  return steps === "" || (!steps.startsWith("..") && steps !== path);
}

function outsideRepo(out: string, repo: string): string {
  const real = realPathOf(resolve(out));
  if (isInside(realPathOf(repo), real)) {
    throw new Error(`--out names a folder outside the repo, got ${out}`);
  }
  return real;
}

export function parseNightOptions(
  argv: readonly string[],
  { now, repo }: Surroundings,
): NightOptions {
  const { values } = parseArgs({
    args: argv.filter((arg) => arg !== "--"),
    options: {
      until: { type: "string" },
      for: { type: "string" },
      memory: { type: "string", default: "20" },
      workers: {
        type: "string",
        default: String(Math.max(1, Math.floor(availableParallelism() / 2))),
      },
      out: { type: "string" },
      heap: { type: "string" },
      grace: { type: "string", default: "400" },
      changed: { type: "string", default: "2" },
      only: { type: "string" },
    },
  });
  const { until, for: lasting, out, heap, only } = values;
  if (out === undefined || (until === undefined) === (lasting === undefined)) {
    throw new Error(USAGE);
  }
  const memoryBytes = positive(values.memory, "--memory") * GIGABYTE;
  const workers = Math.max(
    1,
    Math.floor(positive(values.workers, "--workers")),
  );
  const sharedHeap = Math.floor(memoryBytes / MEGABYTE / workers);
  return {
    endsAt:
      lasting === undefined
        ? nextTimeOf(until ?? "", now)
        : now.getTime() + durationOf(lasting),
    memoryBytes,
    workers,
    out: outsideRepo(out, repo),
    heapMegabytes:
      heap === undefined
        ? Math.min(LARGEST_HEAP, Math.max(SMALLEST_HEAP, sharedHeap))
        : Math.floor(positive(heap, "--heap")),
    graceSeconds: positive(values.grace, "--grace"),
    changedDays: positive(values.changed, "--changed"),
    only: only ?? null,
  };
}
