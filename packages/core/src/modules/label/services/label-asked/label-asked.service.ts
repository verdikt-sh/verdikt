import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { LabelNotYoursException } from "@repo/core/modules/label/domain/label-set/label-set.exceptions";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskLabelsAskedEvent } from "@repo/core/modules/task/domain/task/task-labels-asked.event";

@EventsHandler(TaskLabelsAskedEvent)
@Injectable()
export class LabelAskedService implements IEventHandler<TaskLabelsAskedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly edits: LabelEditService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "label" });
  }

  public async handle({ props }: TaskLabelsAskedEvent): Promise<void> {
    const { taskId, labels, flow } = props;
    try {
      if (labels.length > 0) {
        await this.edits.set({
          taskId,
          set: labels,
          remove: [],
          author: { origin: "hand", name: null },
        });
      }
      if (flow !== null) {
        await this.edits.set({
          taskId,
          set: flow.labels,
          remove: [],
          author: { origin: "flow", name: flow.name },
        });
      }
    } catch (error) {
      if (!(error instanceof LabelNotYoursException)) {
        this.logger.error("the labels of a new task could not be written", {
          err: error,
        });
      }
    }
  }
}
