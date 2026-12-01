import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";

import type { ProcessRow } from "@repo/core/libs/process/process-tree";
import {
  commandLine,
  markerIn,
  testOwnRow,
} from "@repo/core/modules/process/adapters/process/process-table.mapper";
import type { ProcessDetails } from "@repo/core/modules/process/adapters/process/process.port";

const PROC = "/proc";
const BOOT_TIME = /^btime (\d+)$/mu;
const PID_ENTRY = /^\d+$/u;
const USER_HZ = 100;
const STATE_FIELD = 0;
const PPID_FIELD = 1;
const PGID_FIELD = 2;
const START_TICKS_FIELD = 19;
const ZOMBIE = "Z";
const NUL = "\0";
const ROWS_BETWEEN_YIELDS = 128;

export class ProcfsProcessTableClient {
  private bootTimeSeconds: number | null = null;

  public load(): Promise<void> {
    const match = BOOT_TIME.exec(readFileSync(join(PROC, "stat"), "utf8"));
    if (match === null) {
      return Promise.reject(new Error(`${PROC}/stat names no boot time`));
    }
    this.bootTimeSeconds = Number(match[1]);
    this.selfTest();
    return Promise.resolve();
  }

  public async read(): Promise<ProcessRow[]> {
    const bootTime = this.requireBootTime();
    const entries = readdirSync(PROC).filter((entry) => PID_ENTRY.test(entry));
    const rows: ProcessRow[] = [];
    for (let at = 0; at < entries.length; at += ROWS_BETWEEN_YIELDS) {
      if (at > 0) {
        await yieldToEventLoop();
      }
      for (const entry of entries.slice(at, at + ROWS_BETWEEN_YIELDS)) {
        const row = this.readRow(entry, bootTime);
        if (row !== null) {
          rows.push(row);
        }
      }
    }
    return rows;
  }

  public inspect(pid: number, markerName: string): ProcessDetails {
    const folder = join(PROC, String(pid));
    const command = readOrNull(() => readFileSync(join(folder, "cmdline")));
    const environment = readOrNull(() =>
      readFileSync(join(folder, "environ"), "utf8"),
    );
    return {
      command:
        command === null || command.length === 0
          ? null
          : commandLine(
              command
                .toString("utf8")
                .split(NUL)
                .filter((part) => part !== ""),
            ),
      marker:
        environment === null
          ? null
          : markerIn(environment.split(NUL), markerName),
      cwd: readOrNull(() => readlinkSync(join(folder, "cwd"))),
    };
  }

  private readRow(entry: string, bootTime: number): ProcessRow | null {
    const stat = readOrNull(() =>
      readFileSync(join(PROC, entry, "stat"), "utf8"),
    );
    return stat === null
      ? null
      : parseStat({ pid: Number(entry), stat, bootTimeSeconds: bootTime });
  }

  private selfTest(): void {
    testOwnRow(
      "procfs",
      this.readRow(String(process.pid), this.requireBootTime()),
    );
  }

  private requireBootTime(): number {
    if (this.bootTimeSeconds === null) {
      throw new Error("the procfs process table is not loaded");
    }
    return this.bootTimeSeconds;
  }
}

export function parseStat({
  pid,
  stat,
  bootTimeSeconds,
}: {
  pid: number;
  stat: string;
  bootTimeSeconds: number;
}): ProcessRow | null {
  const fields = stat
    .slice(stat.lastIndexOf(")") + 2)
    .trimEnd()
    .split(" ");
  const startTicks = Number(fields[START_TICKS_FIELD]);
  if (!Number.isFinite(startTicks)) {
    return null;
  }
  return {
    pid,
    ppid: Number(fields[PPID_FIELD]),
    pgid: Number(fields[PGID_FIELD]),
    startedAtSeconds: bootTimeSeconds + Math.floor(startTicks / USER_HZ),
    isZombie: fields[STATE_FIELD] === ZOMBIE,
  };
}

function readOrNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}
