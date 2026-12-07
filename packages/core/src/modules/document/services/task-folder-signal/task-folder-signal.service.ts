import { type BeforeApplicationShutdown, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type TaskState,
  TaskService,
} from "@repo/core/modules/task/task.service";

export interface TaskRescanHandler {
  rescan(taskId: string): Promise<void>;
}

export interface TaskFolderSignalHandler extends TaskRescanHandler {
  turnOff(taskId: string): Promise<void>;
}

interface StateCheck {
  turnedOff: boolean;
}

@Injectable()
export class TaskFolderSignalService implements BeforeApplicationShutdown {
  private readonly handlers: TaskFolderSignalHandler[] = [];
  private readonly anyStateHandlers: TaskRescanHandler[] = [];
  private readonly checks = new Map<string, Set<StateCheck>>();
  private readonly behind = new Set<Promise<void>>();
  private closing = false;
  private readonly logger: LoggerPort;

  public constructor(
    private readonly tasks: TaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "document" });
  }

  public handle(handler: TaskFolderSignalHandler): void {
    this.handlers.push(handler);
  }

  public handleOnAndOff(handler: TaskRescanHandler): void {
    this.anyStateHandlers.push(handler);
  }

  public async whenOn(
    taskId: string,
    work: () => Promise<void>,
  ): Promise<void> {
    const check = this.checking(taskId);
    const state = await this.stateOf(taskId);
    this.checked(taskId, check);
    if (state === "on" && !check.turnedOff) {
      await work();
    }
  }

  public async rescan(taskId: string): Promise<void> {
    await Promise.all([
      this.whenOn(taskId, async () => {
        await Promise.all(
          this.handlers.map((handler) => handler.rescan(taskId)),
        );
      }),
      ...this.anyStateHandlers.map((handler) => handler.rescan(taskId)),
    ]);
  }

  public runBehind(work: () => Promise<void>): void {
    if (this.closing) {
      return;
    }
    const running = work().catch((error: unknown) => {
      this.logger.error("a signal of a task folder failed", { err: error });
    });
    this.behind.add(running);
    void running.finally(() => this.behind.delete(running));
  }

  public async settled(): Promise<void> {
    while (this.behind.size > 0) {
      await Promise.all(this.behind);
    }
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closing = true;
    await this.settled();
  }

  public async turnOff(taskId: string): Promise<void> {
    for (const check of this.checks.get(taskId) ?? []) {
      check.turnedOff = true;
    }
    await Promise.all(this.handlers.map((handler) => handler.turnOff(taskId)));
  }

  private checking(taskId: string): StateCheck {
    const check: StateCheck = { turnedOff: false };
    const checks = this.checks.get(taskId) ?? new Set<StateCheck>();
    checks.add(check);
    this.checks.set(taskId, checks);
    return check;
  }

  private checked(taskId: string, check: StateCheck): void {
    const checks = this.checks.get(taskId) ?? null;
    checks?.delete(check);
    if (checks?.size === 0) {
      this.checks.delete(taskId);
    }
  }

  private async stateOf(taskId: string): Promise<TaskState | null> {
    try {
      return await this.tasks.stateOf(taskId);
    } catch (error) {
      this.logger.error("the state of a task could not be read", {
        err: error,
      });
      return null;
    }
  }
}
