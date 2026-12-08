import { readFile, readlink } from "node:fs/promises";
import { join } from "node:path";

import type { ProcessUsage } from "@repo/core/modules/load/adapters/process-usage/process-usage.port";

const PROC = "/proc";
const USER_HZ = 100;
const NS_PER_TICK = 1_000_000_000 / USER_HZ;
const UTIME_FIELD = 11;
const STIME_FIELD = 12;
const RESIDENT = /^VmRSS:\s+(\d+)\s+kB$/mu;
const KIB = 1024;
const CONTAINER = /(?:\/docker-|\/docker\/)([0-9a-f]{64})(?:\.scope)?$/mu;

export class ProcfsProcessUsageClient {
  public async load(): Promise<void> {
    await readFile(join(PROC, "self", "stat"), "utf8");
  }

  public async read(pids: readonly number[]): Promise<ProcessUsage[]> {
    const usages = await Promise.all(pids.map((pid) => readOne(pid)));
    return usages.filter((usage) => usage !== null);
  }

  public async cwd(pid: number): Promise<string | null> {
    try {
      return await readlink(join(PROC, String(pid), "cwd"));
    } catch {
      return null;
    }
  }

  public async container(pid: number): Promise<string | null> {
    try {
      return containerIdOf(
        await readFile(join(PROC, String(pid), "cgroup"), "utf8"),
      );
    } catch {
      return null;
    }
  }
}

async function readOne(pid: number): Promise<ProcessUsage | null> {
  const folder = join(PROC, String(pid));
  try {
    const [stat, status] = await Promise.all([
      readFile(join(folder, "stat"), "utf8"),
      readFile(join(folder, "status"), "utf8"),
    ]);
    return {
      pid,
      cpuNs: cpuTicks(stat) * NS_PER_TICK,
      memoryBytes: Number(RESIDENT.exec(status)?.[1] ?? 0) * KIB,
    };
  } catch {
    return null;
  }
}

export function cpuTicks(stat: string): number {
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return Number(fields[UTIME_FIELD]) + Number(fields[STIME_FIELD]);
}

export function containerIdOf(cgroup: string): string | null {
  for (const line of cgroup.split("\n")) {
    const found = CONTAINER.exec(line);
    if (found?.[1] !== undefined) return found[1];
  }
  return null;
}
