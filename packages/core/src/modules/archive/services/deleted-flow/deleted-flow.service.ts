import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ArchiveService } from "@repo/core/modules/archive/archive.service";
import { FlowDeletedEvent } from "@repo/core/modules/flow/domain/flow/flow-deleted.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@EventsHandler(FlowDeletedEvent)
@Injectable()
export class DeletedFlowService implements IEventHandler<FlowDeletedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly archives: ArchiveService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "archive" });
  }

  public async handle({ writtenByTaskIds }: FlowDeletedEvent): Promise<void> {
    await Promise.all(
      writtenByTaskIds.map(async (taskId) => {
        try {
          await this.archives.archive(taskId);
        } catch (error) {
          this.logger.error(
            "the conversation that wrote a deleted flow could not be archived",
            { taskId, err: error },
          );
        }
      }),
    );
  }
}
