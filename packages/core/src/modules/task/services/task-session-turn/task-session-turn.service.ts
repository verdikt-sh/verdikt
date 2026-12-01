import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionTurnedOnEvent } from "@repo/core/modules/session/domain/session/session-turned-on.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";
import { TaskPickUpService } from "@repo/core/modules/task/services/task-pick-up/task-pick-up.service";

@EventsHandler(SessionTurnedOnEvent)
@Injectable()
export class TaskSessionTurnService implements IEventHandler<SessionTurnedOnEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TASK_LIST) private readonly tasks: TaskListPort,
    private readonly sessions: SessionService,
    private readonly pickUps: TaskPickUpService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "task" });
  }

  public async handle({ taskId }: SessionTurnedOnEvent): Promise<void> {
    try {
      const lock = await this.pickUps.lockOf(taskId);
      if (lock.kind === "refused") {
        await this.sessions.turnOffAll(taskId);
        return;
      }
      if (lock.kind === "folder") {
        return;
      }
      if (await this.tasks.isArchived(taskId)) {
        await this.sessions.turnOffAll(taskId);
        return;
      }
      await this.tasks.turn({ taskId, state: "on" });
    } catch (error) {
      this.logger.error("the task of a session turned on could not turn on", {
        taskId,
        err: error,
      });
    }
  }
}
