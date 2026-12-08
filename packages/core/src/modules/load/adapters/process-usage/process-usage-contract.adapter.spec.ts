import { type ChildProcess, execFile, spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";

import { FakeProcessUsageAdapter } from "@repo/core/modules/load/adapters/process-usage/fake-process-usage.adapter";
import { NodeProcessUsageAdapter } from "@repo/core/modules/load/adapters/process-usage/node-process-usage.adapter";
import type { ProcessUsagePort } from "@repo/core/modules/load/adapters/process-usage/process-usage.port";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { hostPlatform } from "@repo/core/test-utils/platform-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SPIN_ON_DEMAND_FOR_CPU_MS = [
  "-e",
  `process.stdin.setEncoding("utf8").on("data", (ms) => {
    const start = process.cpuUsage();
    let spent = 0;
    while (spent < Number(ms) * 1000) {
      const { user, system } = process.cpuUsage(start);
      spent = user + system;
    }
    process.stdout.write(String(spent) + "\\n");
  });
  process.stdout.write("ready\\n");`,
];
const SPIN_MS = 300;
const IDLE_WORK_MS = 40;
const PS_CPU_TIME_STEP_MS: Partial<Record<NodeJS.Platform, number>> = {
  darwin: 10,
  linux: 1000,
};
const PS_RESOLUTION_MS = PS_CPU_TIME_STEP_MS[process.platform] ?? 0;
const NS_PER_MS = 1_000_000;
const US_PER_MS = 1000;

async function deadPid(): Promise<number> {
  const gone = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise((resolve) => gone.once("exit", resolve));
  return gone.pid ?? 0;
}

interface Child {
  pid: number;
  cwd: string;
  process: ChildProcess;
}

interface Harness {
  adapter: ProcessUsagePort;
  spendCpu(ms: number): Promise<number>;
  readsCwd: boolean;
  resolutionMs: number;
}

function nextLine(child: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    child.stdout?.setEncoding("utf8").once("data", (line: string) => {
      resolve(line.trim());
    });
    child.once("exit", () => reject(new Error("the spinning child exited")));
  });
}

async function spinChild(child: ChildProcess, ms: number): Promise<number> {
  const spent = nextLine(child);
  child.stdin?.write(String(ms));
  return Number(await spent) / US_PER_MS;
}

function readOutput(input: {
  command: string;
  args: string[];
}): Promise<{ exit: { code: number; signal: null }; output: string }> {
  return new Promise((resolve) => {
    execFile(input.command, input.args, (error, stdout) => {
      resolve({
        exit: { code: error === null ? 0 : 1, signal: null },
        output: stdout,
      });
    });
  });
}

async function nodeHarness(
  child: Child,
  native: boolean,
): Promise<Omit<Harness, "readsCwd" | "resolutionMs">> {
  const adapter = new NodeProcessUsageAdapter({
    platform: hostPlatform(),
    logger: new FakeLoggerAdapter(),
    processes: { readOutput } as never,
    ...(native
      ? {}
      : {
          native: () => ({
            load: () => Promise.reject(new Error("no native reader")),
            read: () => [],
            cwd: () => null,
            container: () => null,
          }),
        }),
  });
  await adapter.onModuleInit();
  return { adapter, spendCpu: (ms) => spinChild(child.process, ms) };
}

function fakeHarness(
  child: Child,
): Promise<Omit<Harness, "readsCwd" | "resolutionMs">> {
  const adapter = new FakeProcessUsageAdapter();
  let cpuNs = 1;
  adapter.set({ pid: child.pid, cpuNs, memoryBytes: 4096 });
  adapter.setCwd(child.pid, child.cwd);
  return Promise.resolve({
    adapter,
    spendCpu: (ms) => {
      cpuNs += ms * NS_PER_MS;
      adapter.set({ pid: child.pid, cpuNs, memoryBytes: 4096 });
      return Promise.resolve(ms);
    },
  });
}

describe.runIf(["darwin", "linux"].includes(process.platform)).each([
  {
    name: "FakeProcessUsageAdapter",
    create: fakeHarness,
    readsCwd: true,
    resolutionMs: 0,
  },
  {
    name: "NodeProcessUsageAdapter",
    create: (child: Child) => nodeHarness(child, true),
    readsCwd: true,
    resolutionMs: 0,
  },
  {
    name: "NodeProcessUsageAdapter over ps",
    create: (child: Child) => nodeHarness(child, false),
    readsCwd: false,
    resolutionMs: PS_RESOLUTION_MS,
  },
])(
  "$name keeps the process usage port's contract",
  ({ create, readsCwd, resolutionMs }) => {
    let child: Child;
    let harness: Harness;
    let gonePid: number;

    beforeEach(async () => {
      const cwd = await realpath(tmpdir());
      const spinner = spawn(process.execPath, SPIN_ON_DEMAND_FOR_CPU_MS, {
        cwd,
        stdio: ["pipe", "pipe", "ignore"],
      });
      await nextLine(spinner);
      gonePid = await deadPid();
      child = { pid: spinner.pid ?? gonePid, cwd, process: spinner };
      harness = { ...(await create(child)), readsCwd, resolutionMs };
    });

    afterEach(() => {
      child.process.kill("SIGKILL");
    });

    it("counts the CPU time a busy process spends, in nanoseconds", async () => {
      const [before] = await harness.adapter.read([child.pid]);
      const spunMs = await harness.spendCpu(SPIN_MS);
      const [after] = await harness.adapter.read([child.pid]);

      const spentMs = ((after?.cpuNs ?? 0) - (before?.cpuNs ?? 0)) / NS_PER_MS;
      expect(spunMs).toBeGreaterThanOrEqual(SPIN_MS);
      expect(Math.abs(spentMs - spunMs)).toBeLessThan(
        harness.resolutionMs + IDLE_WORK_MS,
      );
    });

    it("gives the memory a process holds", async () => {
      const [usage] = await harness.adapter.read([child.pid]);

      expect(usage?.pid).toBe(child.pid);
      expect(usage?.memoryBytes).toBeGreaterThan(0);
    });

    it("leaves out a process that is gone", async () => {
      const usages = await harness.adapter.read([gonePid, child.pid]);

      expect(usages.map((usage) => usage.pid)).toEqual([child.pid]);
    });

    it("gives the folder a process works in, when it can read it", async () => {
      expect(await harness.adapter.cwd(child.pid)).toBe(
        harness.readsCwd ? child.cwd : null,
      );
      expect(await harness.adapter.cwd(gonePid)).toBeNull();
    });

    it("names no container for a process that runs on the machine itself", async () => {
      expect(await harness.adapter.container(child.pid)).toBeNull();
      expect(await harness.adapter.container(gonePid)).toBeNull();
    });
  },
);
