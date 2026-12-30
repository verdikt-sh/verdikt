import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";
import {
  TOOL_CALL_REPOSITORY,
  type ToolCallRepositoryPort,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import { ToolTaskService } from "@repo/core/modules/tool/services/tool-task/tool-task.service";

type TaskMove = TaskMovedToOrganisationEvent | TaskReturnedToPersonalEvent;

@EventsHandler(TaskMovedToOrganisationEvent, TaskReturnedToPersonalEvent)
@Injectable()
export class ToolCallOrgService implements IEventHandler<TaskMove> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(TOOL_CALL_REPOSITORY)
    private readonly calls: ToolCallRepositoryPort,
    private readonly tasks: ToolTaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "tool" });
  }

  public async handle({ taskId }: TaskMove): Promise<void> {
    try {
      await this.calls.moveTask(taskId, await this.tasks.orgOf(taskId));
    } catch (error) {
      this.logger.error("the tool calls of a moved task kept their space", {
        taskId,
        err: error,
      });
    }
  }
}
