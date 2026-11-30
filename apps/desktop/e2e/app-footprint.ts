import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import type { ElectronApplication } from "@playwright/test";

const BYTES_PER_UNIT: Record<string, number> = {
  B: 1,
  K: 1024,
  M: 1024 ** 2,
  G: 1024 ** 3,
};
const MB = 1024 ** 2;
const TOP_TIMEOUT_MS = 10_000;
const TOP = "/usr/bin/top";
const HOST_TITLE = "Verdikt Host";
const PTY_TITLE = "Verdikt PTY";

type AppProcess = {
  pid: number;
  type: string;
  name: string | null;
  serviceName: string | null;
  cpuSeconds: number;
};

async function appProcesses(app: ElectronApplication): Promise<AppProcess[]> {
  return app.evaluate(({ app: electronApp }) =>
    electronApp.getAppMetrics().map((metric) => ({
      pid: metric.pid,
      type: metric.type,
      name: metric.name ?? null,
      serviceName: metric.serviceName ?? null,
      cpuSeconds: metric.cpu.cumulativeCPUUsage ?? 0,
    })),
  );
}

export async function verdiktPids(app: ElectronApplication): Promise<number[]> {
  const processes = await appProcesses(app);
  const missing = [HOST_TITLE, PTY_TITLE].filter(
    (title) => !processes.some((one) => one.name === title),
  );
  if (missing.length > 0) {
    throw new Error(
      `getAppMetrics() does not list ${missing.join(" and ")}, so the footprint would leave them out; it lists ${processes.map((one) => `${one.type} ${one.name ?? one.serviceName ?? ""}`.trim()).join(", ")}`,
    );
  }
  return processes.map(({ pid }) => pid);
}

function bytesOf(memory: string): number {
  const match = /^([\d.]+)([BKMG])[+-]?$/u.exec(memory.trim());
  if (match === null) {
    throw new Error(`top printed a memory it cannot read: ${memory}`);
  }
  return Number(match[1]) * (BYTES_PER_UNIT[match[2] ?? "B"] ?? 1);
}

export function physicalFootprintMb(pids: readonly number[]): number {
  const output = execFileSync(
    TOP,
    [
      "-l",
      "1",
      "-stats",
      "pid,mem",
      ...pids.flatMap((pid) => ["-pid", String(pid)]),
    ],
    {
      encoding: "utf8",
      timeout: TOP_TIMEOUT_MS,
      env: { ...process.env, LC_ALL: "C" },
    },
  );
  const seen = new Map<number, number>();
  for (const line of output.split("\n")) {
    const match = /^\s*(\d+)\s+(\S+)\s*$/u.exec(line);
    if (match === null) continue;
    const pid = Number(match[1]);
    if (pids.includes(pid)) seen.set(pid, bytesOf(match[2] ?? ""));
  }
  const missing = pids.filter((pid) => !seen.has(pid));
  if (missing.length > 0) {
    throw new Error(`top did not list ${missing.join(", ")}`);
  }
  return [...seen.values()].reduce((total, bytes) => total + bytes, 0) / MB;
}

async function coreShareOver(
  app: ElectronApplication,
  ms: number,
): Promise<number> {
  const before = await appProcesses(app);
  await sleep(ms);
  const after = await appProcesses(app);
  const spent = after.reduce((total, sample) => {
    const earlier = before.find((one) => one.pid === sample.pid);
    return total + sample.cpuSeconds - (earlier?.cpuSeconds ?? 0);
  }, 0);
  return spent / (ms / 1000);
}

export async function coreShareAtRest(
  app: ElectronApplication,
  rest: { windowMs: number; windows: number },
): Promise<number> {
  let share = Number.POSITIVE_INFINITY;
  for (let window = 0; window < rest.windows; window += 1) {
    share = Math.min(share, await coreShareOver(app, rest.windowMs));
  }
  return share;
}
