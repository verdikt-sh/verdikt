import { type ChildProcess, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createInterface } from "node:readline";

import { parseJsonObject } from "../lib/json.mts";
import {
  isProcessEntry,
  killOwned,
  type ProcessEntry,
} from "./process-table.mts";

export interface Reaper {
  pid: number | null;
  watch: (entries: readonly ProcessEntry[]) => void;
  release: () => Promise<void>;
}

interface Order {
  entries: ProcessEntry[];
  isReleased: boolean;
}

function orderOf(line: string): Order {
  const { entries, isReleased } = parseJsonObject(line, "the reaper's order");
  return {
    entries: Array.isArray(entries) ? entries.filter(isProcessEntry) : [],
    isReleased: isReleased === true,
  };
}

function send(child: ChildProcess, order: Order): void {
  child.stdin?.write(`${JSON.stringify(order)}\n`);
}

export function startReaper(scratch: string): Reaper {
  const child = spawn(process.execPath, [import.meta.filename, scratch], {
    detached: true,
    stdio: ["pipe", "ignore", "ignore"],
  });
  child.stdin.on("error", () => null);
  const exited = new Promise<void>((done) => {
    child.on("exit", () => {
      done();
    });
    child.on("error", () => {
      done();
    });
  });
  return {
    pid: child.pid ?? null,
    watch: (entries) => {
      send(child, { entries: [...entries], isReleased: false });
    },
    release: async () => {
      send(child, { entries: [], isReleased: true });
      child.stdin.end();
      await exited;
    },
  };
}

async function reap(scratch: string): Promise<void> {
  let order: Order = { entries: [], isReleased: false };
  for await (const line of createInterface({ input: process.stdin })) {
    order = orderOf(line);
  }
  if (!order.isReleased) await killOwned(order.entries);
  rmSync(scratch, { recursive: true, force: true });
}

if (process.argv[1] === import.meta.filename) {
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => null);
  }
  await reap(process.argv[2] ?? "");
}
