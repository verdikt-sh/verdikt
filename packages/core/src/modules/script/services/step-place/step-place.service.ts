import { Injectable } from "@nestjs/common";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export type StepPlace =
  | { kind: "ready"; place: WorktreePlace }
  | { kind: "off" }
  | { kind: "worktree-failed" };

@Injectable()
export class StepPlaceService {
  private readonly waits = new Map<string, AbortController>();

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly launches: LaunchWaitService,
  ) {}

  public leave(key: string): void {
    this.waits.get(key)?.abort();
  }

  public async placeAfterLaunch(
    key: string,
    taskId: string,
  ): Promise<StepPlace> {
    const place = await this.worktrees.placeOf(taskId);
    if (place !== null) {
      return { kind: "ready", place };
    }
    const waiting = new AbortController();
    this.waits.set(key, waiting);
    try {
      const settled = await this.worktrees.settled(taskId, waiting.signal);
      if (settled === null) {
        return { kind: "off" };
      }
      if (settled.kind === "failed") {
        return { kind: "worktree-failed" };
      }
      const end = await this.launches.ended(taskId, {
        signal: waiting.signal,
        start: () => Promise.resolve(),
      });
      const ready = end === "off" ? null : await this.worktrees.placeOf(taskId);
      return ready === null ? { kind: "off" } : { kind: "ready", place: ready };
    } catch (error) {
      if (waiting.signal.aborted) {
        return { kind: "off" };
      }
      throw error;
    } finally {
      this.waits.delete(key);
    }
  }
}
