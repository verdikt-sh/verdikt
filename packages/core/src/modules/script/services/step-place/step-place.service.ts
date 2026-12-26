import { Injectable } from "@nestjs/common";
import type { StepScriptEnding } from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import type { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export type StepPlace =
  | { kind: "ready"; place: WorktreePlace }
  | { kind: "off"; ending: "stopped" | "interrupted" }
  | { kind: "worktree-failed" };

@Injectable()
export class StepPlaceService {
  private readonly waits = new Map<string, AbortController>();
  private readonly turnedOff = new Set<string>();
  private readonly leftOn = new Set<string>();

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly launches: LaunchWaitService,
    private readonly tasks: TaskService,
  ) {}

  public turned({ taskId, state }: TaskStateChangedEvent): void {
    if (state === "off") {
      this.turnedOff.add(taskId);
    } else {
      this.turnedOff.delete(taskId);
      this.leftOn.delete(taskId);
    }
  }

  public foundLeftOn(taskId: string): void {
    this.leftOn.add(taskId);
  }

  public endingFor(taskId: string, ending: StepScriptEnding): StepScriptEnding {
    return ending === "stopped" && this.leftOn.has(taskId)
      ? "interrupted"
      : ending;
  }

  public leave(key: string): void {
    this.waits.get(key)?.abort();
  }

  public async placeAfterLaunch(
    key: string,
    taskId: string,
  ): Promise<StepPlace> {
    const found = await this.launched(key, taskId);
    const off =
      found.kind === "ready" && (await this.tasks.stateOf(taskId)) === "off";
    return off ? this.offOf(taskId) : found;
  }

  private offOf(taskId: string): StepPlace {
    return {
      kind: "off",
      ending: this.turnedOff.has(taskId) ? "stopped" : "interrupted",
    };
  }

  private async launched(key: string, taskId: string): Promise<StepPlace> {
    const waiting = new AbortController();
    this.waits.set(key, waiting);
    try {
      const place = await this.worktrees.placeOf(taskId);
      if (place === null) {
        const settled = await this.worktrees.settled(taskId, waiting.signal);
        if (settled === null) {
          return this.offOf(taskId);
        }
        if (settled.kind === "failed") {
          return { kind: "worktree-failed" };
        }
      }
      const end = await (place === null
        ? this.launches.ended(taskId, {
            signal: waiting.signal,
            start: () => Promise.resolve(),
          })
        : this.launches.endedInWorktree(taskId, waiting.signal));
      const ready = end === "off" ? null : await this.worktrees.placeOf(taskId);
      return ready === null
        ? this.offOf(taskId)
        : { kind: "ready", place: ready };
    } catch (error) {
      if (waiting.signal.aborted) {
        return this.offOf(taskId);
      }
      throw error;
    } finally {
      this.waits.delete(key);
    }
  }
}
