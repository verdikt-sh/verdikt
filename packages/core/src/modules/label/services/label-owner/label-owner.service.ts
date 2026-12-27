import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  LABEL_DB,
  type LabelDb,
} from "@repo/core/modules/label/database/label.tables";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import { TaskReturnedToPersonalEvent } from "@repo/core/modules/task/domain/task/task-returned-to-personal.event";
import { TaskService } from "@repo/core/modules/task/task.service";

type TaskMove = TaskMovedToOrganisationEvent | TaskReturnedToPersonalEvent;

@EventsHandler(TaskMovedToOrganisationEvent, TaskReturnedToPersonalEvent)
@Injectable()
export class LabelOwnerService
  implements IEventHandler<TaskMove>, OnApplicationBootstrap
{
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(LABEL_DB) private readonly db: LabelDb,
    private readonly edits: LabelEditService,
    private readonly tasks: TaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "label" });
  }

  public handle({ taskId }: TaskMove): Promise<void> {
    return this.logged(() => this.edits.follow([taskId]));
  }

  public onApplicationBootstrap(): Promise<void> {
    return this.logged(async () => {
      const left = await this.leftBehind();
      if (left.length > 0) {
        await this.edits.follow(left);
      }
    });
  }

  private async leftBehind(): Promise<string[]> {
    const labelled = await this.db
      .selectFrom("task_label")
      .select(["task_id", "org_id"])
      .distinct()
      .execute();
    if (labelled.length === 0) {
      return [];
    }
    const owners = await this.tasks.factsOf(
      labelled.map(({ task_id: taskId }) => taskId),
    );
    return labelled
      .filter((row) => {
        const task = owners.get(row.task_id);
        return task !== undefined && task.orgId !== row.org_id;
      })
      .map(({ task_id: taskId }) => taskId);
  }

  private async logged(follow: () => Promise<void>): Promise<void> {
    try {
      await follow();
    } catch (error) {
      this.logger.error("labels could not follow their task", { err: error });
    }
  }
}
