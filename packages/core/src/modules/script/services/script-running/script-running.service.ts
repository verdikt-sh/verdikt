import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export type TaskRunning = "running" | "ready" | "stopped";

export interface TaskRunningChange {
  taskId: string;
  running: TaskRunning;
}

export interface TaskRunningChanges {
  changes: TaskRunningChange[];
}

export interface WatchRunningOptions {
  signal?: AbortSignal | undefined;
}

function aborted(signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (signal === undefined) {
      return;
    }
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener(
      "abort",
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

@Injectable()
export class ScriptRunningService {
  private readonly bootedAt: Date;

  public constructor(
    private readonly processes: ProcessService,
    private readonly views: ScriptViewService,
    private readonly watch: ScriptWatchService,
    private readonly tasks: TaskService,
    clock: ClockService,
  ) {
    this.bootedAt = clock.now();
  }

  public async runningOf(taskId: string): Promise<TaskRunning> {
    if (this.processes.isOwnerLive({ kind: "worktree", id: taskId })) {
      return "running";
    }
    const launch = await this.views.knownRunOf(scriptRunIdOf(taskId, "launch"));
    const passed = launch?.status === "passed" || launch?.status === "absent";
    return passed && launch.updatedAt >= this.bootedAt ? "ready" : "stopped";
  }

  public async *changes({
    signal,
  }: WatchRunningOptions): AsyncGenerator<TaskRunningChanges> {
    const known = new Map<string, TaskRunning>();
    const stop = aborted(signal);
    let first = true;
    for (;;) {
      if (signal?.aborted === true) {
        return;
      }
      const next = Promise.race([
        this.processes.changed(),
        this.watch.anyEnded(),
        stop,
      ]);
      const changes = await this.changesSince(known);
      if (first || changes.length > 0) {
        first = false;
        yield { changes };
      }
      await next;
    }
  }

  private async changesSince(
    known: Map<string, TaskRunning>,
  ): Promise<TaskRunningChange[]> {
    const changes: TaskRunningChange[] = [];
    for (const taskId of await this.tasks.turnedOnIds()) {
      const running = await this.runningOf(taskId);
      if (known.get(taskId) !== running) {
        known.set(taskId, running);
        changes.push({ taskId, running });
      }
    }
    return changes;
  }
}
