import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import {
  type ScriptRunAggregate,
  scriptRunIdOf,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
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
    @Inject(SCRIPT_RUN_REPOSITORY)
    private readonly runs: ScriptRunRepositoryPort,
    private readonly watch: ScriptWatchService,
    private readonly tasks: TaskService,
    clock: ClockService,
  ) {
    this.bootedAt = clock.now();
  }

  public async runningOf(taskId: string): Promise<TaskRunning> {
    return (await this.readingsOf([taskId])).get(taskId) ?? "stopped";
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
    const readings = await this.readingsOf(await this.tasks.turnedOnIds());
    const changes = [...readings]
      .filter(([taskId, running]) => known.get(taskId) !== running)
      .map(([taskId, running]) => ({ taskId, running }));
    for (const { taskId, running } of changes) {
      known.set(taskId, running);
    }
    return changes;
  }

  private async readingsOf(
    taskIds: readonly string[],
  ): Promise<Map<string, TaskRunning>> {
    const read = taskIds.map((taskId) => {
      const launchId = scriptRunIdOf(taskId, "launch");
      return {
        taskId,
        launchId,
        live: this.processes.isOwnerLive({ kind: "worktree", id: taskId }),
        unwritten: this.watch.unwrittenOf(launchId),
      };
    });
    const found = await this.runs.findByIds(
      read
        .filter(({ live, unwritten }) => !live && unwritten === null)
        .map(({ launchId }) => launchId),
    );
    const written = new Map(found.map((run) => [run.id, run]));
    return new Map(
      read.map(({ taskId, launchId, live, unwritten }) => [
        taskId,
        live
          ? "running"
          : this.leftBy(unwritten ?? written.get(launchId) ?? null),
      ]),
    );
  }

  private leftBy(launch: ScriptRunAggregate | null): "ready" | "stopped" {
    const passed = launch?.status === "passed" || launch?.status === "absent";
    return passed && launch.updatedAt >= this.bootedAt ? "ready" : "stopped";
  }
}
