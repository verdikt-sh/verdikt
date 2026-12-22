import { Injectable } from "@nestjs/common";
import type { WorktreeFailure } from "@repo/core/modules/worktree/domain/worktree/worktree.aggregate";
import type {
  WorktreePlace,
  WorktreeSettled,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

export interface WorktreeReads {
  signal: AbortSignal;
  failure: () => Promise<WorktreeFailure | null>;
  place: () => Promise<WorktreePlace | null>;
}

interface Wake {
  woken: Promise<void>;
  forget: () => void;
}

@Injectable()
export class WorktreeWaitService {
  private readonly sleepers = new Map<string, Set<() => void>>();

  public wake(taskId: string): void {
    const sleepers = this.sleepers.get(taskId);
    this.sleepers.delete(taskId);
    for (const woken of sleepers ?? []) {
      woken();
    }
  }

  public async settled(
    taskId: string,
    { signal, ...reads }: WorktreeReads,
  ): Promise<WorktreeSettled | null> {
    while (!signal.aborted) {
      const wake = this.wakeOf(taskId, signal);
      try {
        const settled = await this.readOnce(reads);
        if (settled !== null) {
          // oxlint-disable-next-line typescript/no-unnecessary-condition -- the signal can abort during the awaited reads
          return signal.aborted ? null : settled;
        }
        await wake.woken;
      } finally {
        wake.forget();
      }
    }
    return null;
  }

  private async readOnce({
    failure,
    place,
  }: Omit<WorktreeReads, "signal">): Promise<WorktreeSettled | null> {
    const failed = await failure();
    if (failed !== null) {
      return { kind: "failed", failure: failed };
    }
    const ready = await place();
    return ready === null ? null : { kind: "ready", place: ready };
  }

  private wakeOf(taskId: string, signal: AbortSignal): Wake {
    const sleepers = this.sleepers.get(taskId) ?? new Set<() => void>();
    this.sleepers.set(taskId, sleepers);
    const { promise, resolve } = Promise.withResolvers<void>();
    const woken = (): void => {
      resolve();
    };
    sleepers.add(woken);
    signal.addEventListener("abort", woken, { once: true });
    return {
      woken: promise,
      forget: () => {
        signal.removeEventListener("abort", woken);
        sleepers.delete(woken);
        if (sleepers.size === 0 && this.sleepers.get(taskId) === sleepers) {
          this.sleepers.delete(taskId);
        }
      },
    };
  }
}
