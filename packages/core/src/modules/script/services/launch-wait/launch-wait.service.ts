import { Injectable } from "@nestjs/common";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import type { ScriptRunStateResponseDto } from "@repo/core/modules/script/mappers/script-run.response.dto";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { TaskService } from "@repo/core/modules/task/task.service";

export type LaunchEnd = "passed" | "absent" | "off";

export type WorktreeLaunchEnd = LaunchEnd | "failed" | "idle";

type EndOf<End> = (status: ScriptRunStateResponseDto["status"]) => End | null;

export interface LaunchWait {
  signal: AbortSignal;
  start: () => Promise<void>;
}

function abortion(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const fail = (): void => {
      reject(signal.reason);
    };
    if (signal.aborted) {
      fail();
      return;
    }
    signal.addEventListener("abort", fail, { once: true });
  });
}

const UNSETTLED: ReadonlySet<ScriptRunStateResponseDto["status"]> = new Set([
  "running",
  "starting",
  "waiting",
]);

@Injectable()
export class LaunchWaitService {
  public constructor(
    private readonly watch: ScriptWatchService,
    private readonly views: ScriptViewService,
    private readonly tasks: TaskService,
  ) {}

  public async ended(
    taskId: string,
    { signal, start }: LaunchWait,
  ): Promise<LaunchEnd> {
    const launch = scriptRunIdOf(taskId, "launch");
    const floor =
      this.watch.opens(launch) - (this.watch.status(launch) === null ? 0 : 1);
    await start();
    for (;;) {
      signal.throwIfAborted();
      const end = await this.nextEnd<LaunchEnd>(taskId, {
        signal,
        endOf: (status) =>
          this.watch.opens(launch) > floor &&
          (status === "passed" || status === "absent")
            ? status
            : null,
      });
      if (end !== null) {
        return end;
      }
    }
  }

  public async endedInWorktree(
    taskId: string,
    signal: AbortSignal,
  ): Promise<WorktreeLaunchEnd> {
    let asked = false;
    for (;;) {
      signal.throwIfAborted();
      const end = await this.nextEnd<WorktreeLaunchEnd>(taskId, {
        signal,
        endOf: (status) => {
          if (status === "waiting" || status === "declined") {
            asked = true;
            return null;
          }
          return status === "passed" ||
            status === "absent" ||
            status === "idle" ||
            (status === "failed" && !asked)
            ? status
            : null;
        },
      });
      if (end !== null) {
        return end;
      }
    }
  }

  public async settledInWorktree(
    taskId: string,
    signal: AbortSignal,
  ): Promise<void> {
    let end: LaunchEnd | null = null;
    while (end === null) {
      signal.throwIfAborted();
      end = await this.nextEnd<LaunchEnd>(taskId, {
        signal,
        endOf: (status) => (UNSETTLED.has(status) ? null : "passed"),
      });
    }
  }

  private async nextEnd<End extends string>(
    taskId: string,
    { signal, endOf }: { signal: AbortSignal; endOf: EndOf<End> },
  ): Promise<End | "off" | null> {
    const round = new AbortController();
    const wake = AbortSignal.any([signal, round.signal]);
    const opened = Promise.race([
      this.watch.begun(scriptRunIdOf(taskId, "launch"), wake),
      this.watch.begun(scriptRunIdOf(taskId, "teardown"), wake),
    ]);
    try {
      const last = await Promise.race([
        this.lastStateOf(taskId),
        abortion(wake),
      ]);
      const end = last === null ? null : endOf(last.status);
      if (end !== null) {
        return end;
      }
      if ((await this.tasks.stateOf(taskId)) === "off") {
        return "off";
      }
      await opened;
      return null;
    } finally {
      round.abort();
    }
  }

  private async lastStateOf(
    taskId: string,
  ): Promise<ScriptRunStateResponseDto | null> {
    let last: ScriptRunStateResponseDto | null = null;
    for await (const change of this.views.watchRun({
      taskId,
      script: "launch",
      after: 0,
    })) {
      last = change.state ?? last;
    }
    return last;
  }
}
