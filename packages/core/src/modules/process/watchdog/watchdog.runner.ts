import type { Readable } from "node:stream";

import { sendSignal } from "@repo/core/libs/process/process-signal";
import {
  expandTree,
  protectedProcesses,
  signalTargets,
  type ExpandedTree,
  type ProcessRow,
  type ProcessSignal,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";
import { withGroupMembers } from "@repo/core/modules/process/adapters/process/process-table.mapper";
import type { ProcessPort } from "@repo/core/modules/process/adapters/process/process.port";
import { PsProcessTableClient } from "@repo/core/modules/process/adapters/process/ps-process-table.client";

export interface WatchdogRunnerOptions {
  input: Readable;
  readParentPid: () => number;
  log: (message: string) => void;
  exit: (code: number) => void;
  parentPollMs: number;
  graceMs: number;
  killWaitMs: number;
  pollMs: number;
  tableRetryMs: number;
}

const MAX_TABLE_FAILURES = 20;

const WATCHDOG_TIMINGS = {
  parentPollMs: 1000,
  graceMs: 1500,
  killWaitMs: 500,
  pollMs: 100,
  tableRetryMs: 500,
};

export interface WatchdogProcess {
  input: Readable;
  readParentPid: () => number;
  selfPid: () => number;
  log: (message: string) => void;
  exit: (code: number) => void;
}

export function runWatchdog(host: WatchdogProcess): void {
  const table = new PsProcessTableClient();
  new WatchdogRunner(
    {
      readTable: () => table.read(),
      signal: sendSignal,
      selfPid: host.selfPid,
    },
    {
      input: host.input,
      readParentPid: host.readParentPid,
      log: host.log,
      exit: host.exit,
      ...WATCHDOG_TIMINGS,
    },
  ).run();
}

export class WatchdogRunner {
  private trees: ProcessTree[] = [];
  private groups: number[][] = [];
  private buffered = "";
  private finishing = false;
  private parentTimer: NodeJS.Timeout | null = null;

  public constructor(
    private readonly port: Pick<
      ProcessPort,
      "readTable" | "signal" | "selfPid"
    >,
    private readonly options: WatchdogRunnerOptions,
  ) {}

  public run(): void {
    const { input, readParentPid, parentPollMs } = this.options;
    const parentPid = readParentPid();
    input.setEncoding("utf8");
    input.on("data", (chunk: string) => {
      this.receive(chunk);
    });
    input.once("end", () => {
      void this.finish("link closed");
    });
    input.once("close", () => {
      void this.finish("link closed");
    });
    input.once("error", () => {
      void this.finish("link failed");
    });
    this.parentTimer = setInterval(() => {
      if (readParentPid() !== parentPid) {
        void this.finish("parent changed");
      }
    }, parentPollMs);
  }

  private receive(chunk: string): void {
    this.buffered += chunk;
    const lines = this.buffered.split("\n");
    this.buffered = lines.pop() ?? "";
    for (const line of lines) {
      const trees = readTrees(line);
      if (trees === null) {
        this.options.log(`ignored an unreadable message: ${line.slice(0, 80)}`);
      } else {
        this.trees = trees;
      }
    }
  }

  private async finish(reason: string): Promise<void> {
    if (this.finishing) {
      return;
    }
    this.finishing = true;
    if (this.parentTimer !== null) {
      clearInterval(this.parentTimer);
    }
    const { log, exit, graceMs, killWaitMs } = this.options;
    if (this.trees.length === 0) {
      exit(0);
      return;
    }
    log(`${reason}: stopping ${this.trees.length} process trees`);
    try {
      let remaining = await this.signalAll("SIGTERM");
      if (remaining > 0) {
        remaining = await this.waitUntilGone(graceMs);
      }
      if (remaining > 0) {
        await this.signalAll("SIGKILL");
        remaining = await this.waitUntilGone(killWaitMs);
      }
      if (remaining > 0) {
        log(`${remaining} processes could not be confirmed gone`);
      }
      exit(0);
    } catch (error) {
      log(`could not finish: ${String(error)}`);
      exit(1);
    }
  }

  private async signalAll(signal: ProcessSignal): Promise<number> {
    const expanded = await this.expandAll();
    for (const target of expanded.flatMap(signalTargets)) {
      this.port.signal(target, signal);
    }
    return countRows(expanded);
  }

  private async waitUntilGone(timeoutMs: number): Promise<number> {
    const deadline = performance.now() + timeoutMs;
    let remaining = countRows(await this.expandAll());
    while (remaining > 0 && performance.now() < deadline) {
      await new Promise((resolve) => {
        setTimeout(resolve, this.options.pollMs);
      });
      remaining = countRows(await this.expandAll());
    }
    return remaining;
  }

  private async expandAll(): Promise<ExpandedTree[]> {
    const rows = await this.readRows();
    const protection = protectedProcesses(rows, this.port.selfPid());
    const expanded = this.trees.map((tree, index) =>
      expandTree({
        rows,
        tree: withGroupMembers({
          rows,
          tree,
          groups: this.groups[index] ?? [],
        }),
        protection,
      }),
    );
    this.trees = expanded.map((entry) => entry.tree);
    this.groups = expanded.map((entry) => entry.groups);
    return expanded;
  }

  private async readRows(): Promise<ProcessRow[]> {
    let failure: unknown = null;
    for (let attempt = 0; attempt < MAX_TABLE_FAILURES; attempt += 1) {
      try {
        return await this.port.readTable();
      } catch (error) {
        failure = error;
        await new Promise((resolve) => {
          setTimeout(resolve, this.options.tableRetryMs);
        });
      }
    }
    throw new Error("the process table cannot be read", { cause: failure });
  }
}

function readTrees(line: string): ProcessTree[] | null {
  try {
    const message: unknown = JSON.parse(line);
    const trees: unknown =
      typeof message === "object" && message !== null
        ? Reflect.get(message, "trees")
        : null;
    return Array.isArray(trees) && trees.every(isTree) ? trees : null;
  } catch {
    return null;
  }
}

function isIdentity(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    Number.isInteger(Reflect.get(value, "pid")) &&
    Number.isInteger(Reflect.get(value, "startedAtSeconds"))
  );
}

function isTree(value: unknown): value is ProcessTree {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const members: unknown = Reflect.get(value, "members");
  return (
    isIdentity(Reflect.get(value, "root")) &&
    Array.isArray(members) &&
    members.every(isIdentity)
  );
}

function countRows(expanded: readonly ExpandedTree[]): number {
  return expanded.reduce((total, tree) => total + tree.rows.length, 0);
}
