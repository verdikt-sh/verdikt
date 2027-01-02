import { Inject, Injectable } from "@nestjs/common";
import {
  expandTree,
  isSameProcess,
  orphansIn,
  protectedProcesses,
  signalTargets,
  type ExpandedTree,
  type ProcessIdentity,
  type ProcessRow,
  type ProcessSignal,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";
import type { ProcessOwner } from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { withGroupMembers } from "@repo/core/modules/process/adapters/process/process-table.mapper";
import {
  PROCESS_PORT,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import {
  type DEFAULT_PROCESS_TIMINGS,
  PROCESS_TIMINGS,
} from "@repo/core/modules/process/services/process-launch/process-launch.config";

export type ReapOutcome = "dead" | "killed" | "unconfirmed";

export interface ReapResult {
  outcome: ReapOutcome;
  tree: ProcessTree;
}

export interface ReapOptions {
  hangupMs: number | null;
  graceMs: number;
  killWaitMs: number;
  pollMs: number;
}

interface WaitOptions extends ReapOptions {
  timeoutMs: number;
  notAwaited?: readonly ProcessIdentity[];
}

@Injectable()
export class ProcessReaperService {
  public constructor(
    @Inject(PROCESS_PORT) private readonly port: ProcessPort,
    @Inject(PROCESS_TIMINGS)
    private readonly timings: typeof DEFAULT_PROCESS_TIMINGS,
  ) {}

  public optionsOf(
    graceMs: number,
    hangupMs: number | null = null,
  ): ReapOptions {
    return {
      hangupMs,
      graceMs,
      killWaitMs: this.timings.killWaitMs,
      pollMs: this.timings.pollMs,
    };
  }

  public optionsFor(
    { owner, runsInPty }: { owner: ProcessOwner; runsInPty: boolean },
    { graceMs, stopping }: { graceMs: number; stopping: boolean },
  ): ReapOptions {
    const isSession = owner.kind === "session";
    if (stopping) {
      return this.optionsOf(graceMs, runsInPty && !isSession ? 0 : null);
    }
    const hangsUp = runsInPty || isSession;
    return this.optionsOf(graceMs, hangsUp ? this.timings.hangupMs : null);
  }

  public async reap(
    tree: ProcessTree,
    options: ReapOptions,
  ): Promise<ReapResult> {
    let current = tree;
    try {
      const first = await this.expand({ tree, groups: [] });
      current = first.tree;
      if (first.rows.length === 0) {
        return { outcome: "dead", tree: current };
      }
      let beforeTerm = first;
      if (options.hangupMs !== null) {
        this.signal(first, "SIGHUP");
        beforeTerm = await this.waitUntilGone(first, {
          ...options,
          timeoutMs: options.hangupMs,
          notAwaited: orphansIn(first),
        });
        current = beforeTerm.tree;
        if (beforeTerm.rows.length === 0) {
          return { outcome: "killed", tree: current };
        }
      }
      this.signal(beforeTerm, "SIGTERM");
      const afterTerm = await this.waitUntilGone(beforeTerm, {
        ...options,
        timeoutMs: options.graceMs,
      });
      current = afterTerm.tree;
      if (afterTerm.rows.length === 0) {
        return { outcome: "killed", tree: current };
      }
      this.signal(afterTerm, "SIGKILL");
      const afterKill = await this.waitUntilGone(afterTerm, {
        ...options,
        timeoutMs: options.killWaitMs,
      });
      current = afterKill.tree;
      return {
        outcome: afterKill.rows.length === 0 ? "killed" : "unconfirmed",
        tree: current,
      };
    } catch {
      return { outcome: "unconfirmed", tree: current };
    }
  }

  private async expand({
    tree,
    groups,
  }: Pick<ExpandedTree, "tree" | "groups">): Promise<ExpandedTree> {
    const rows = await this.port.readTable();
    return expandTree({
      rows,
      tree: withGroupMembers({ rows, tree, groups }),
      protection: protectedProcesses(rows, this.port.selfPid()),
    });
  }

  private async waitUntilGone(
    signalled: ExpandedTree,
    { timeoutMs, pollMs, notAwaited = [] }: WaitOptions,
  ): Promise<ExpandedTree> {
    const isAwaited = (row: ProcessRow): boolean =>
      !notAwaited.some((identity) => isSameProcess(row, identity));
    const deadline = performance.now() + timeoutMs;
    let expanded = await this.expand(signalled);
    while (expanded.rows.some(isAwaited) && performance.now() < deadline) {
      await new Promise((resolve) => {
        setTimeout(resolve, pollMs);
      });
      expanded = await this.expand(expanded);
    }
    return expanded;
  }

  private signal(expanded: ExpandedTree, signal: ProcessSignal): void {
    for (const target of signalTargets(expanded)) {
      this.port.signal(target, signal);
    }
  }
}
