import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import { isJsonObject } from "../lib/json.mts";

export interface ProcessEntry {
  pid: number;
  ppid: number;
  pgid: number;
  start: string;
  rssBytes: number;
}

const run = promisify(execFile);
const LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+?)\s*$/u;
const TABLE_BYTES = 64 * 1024 ** 2;
const KILL_ROUNDS = 50;
const KILL_PAUSE_MS = 50;

export function parseProcessTable(text: string): ProcessEntry[] {
  return text.split("\n").flatMap((line) => {
    const match = LINE.exec(line);
    if (match === null || match[5]?.startsWith("Z")) return [];
    return [
      {
        pid: Number(match[1]),
        ppid: Number(match[2]),
        pgid: Number(match[3]),
        rssBytes: Number(match[4]) * 1024,
        start: match[6] ?? "",
      },
    ];
  });
}

export async function readProcessTable(): Promise<ProcessEntry[]> {
  const { stdout } = await run(
    "ps",
    ["-A", "-o", "pid=,ppid=,pgid=,rss=,stat=,lstart="],
    { env: { ...process.env, LC_ALL: "C" }, maxBuffer: TABLE_BYTES },
  );
  return parseProcessTable(stdout);
}

export function isProcessEntry(value: unknown): value is ProcessEntry {
  return (
    isJsonObject(value) &&
    ["pid", "ppid", "pgid", "rssBytes"].every(
      (name) => typeof value[name] === "number",
    ) &&
    typeof value.start === "string"
  );
}

function isSame(left: ProcessEntry, right: ProcessEntry): boolean {
  return left.pid === right.pid && left.start === right.start;
}

export function ownedProcesses(
  known: readonly ProcessEntry[],
  table: readonly ProcessEntry[],
): ProcessEntry[] {
  const groups = new Set(
    known.filter(({ pid, pgid }) => pid === pgid).map(({ pid }) => pid),
  );
  const owned = new Map(
    table
      .filter(
        (entry) =>
          groups.has(entry.pgid) || known.some((one) => isSame(one, entry)),
      )
      .map((entry) => [entry.pid, entry]),
  );
  for (const { pid } of owned.values()) {
    for (const entry of table) {
      if (entry.ppid === pid && !owned.has(entry.pid)) {
        owned.set(entry.pid, entry);
      }
    }
  }
  return [...owned.values()];
}

function kill(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    return;
  }
}

export async function killOwned(
  known: readonly ProcessEntry[],
): Promise<ProcessEntry[]> {
  let left = [...known];
  for (let round = 0; round < KILL_ROUNDS; round += 1) {
    left = ownedProcesses(left, await readProcessTable());
    if (left.length === 0) return [];
    for (const { pid } of left) kill(pid);
    await sleep(KILL_PAUSE_MS);
  }
  return left;
}
