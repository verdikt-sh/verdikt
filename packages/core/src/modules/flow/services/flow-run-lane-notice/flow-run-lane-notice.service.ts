import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { LaneWorktreeReadyEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-ready.event";
import { LaneWorktreeRemovedEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-removed.event";

type LaneChange = LaneWorktreeReadyEvent | LaneWorktreeRemovedEvent;

@EventsHandler(LaneWorktreeReadyEvent, LaneWorktreeRemovedEvent)
@Injectable()
export class FlowRunLaneNoticeService implements IEventHandler<LaneChange> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly notice: FlowRunNoticeService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async handle(event: LaneChange): Promise<void> {
    const run = await this.runs.getById(event.runId).catch((error: unknown) => {
      this.logger.warn("the run of a lane worktree could not be read", {
        runId: event.runId,
        err: error,
      });
      return null;
    });
    if (run !== null) {
      this.notice.viewChanged(run);
    }
  }
}
