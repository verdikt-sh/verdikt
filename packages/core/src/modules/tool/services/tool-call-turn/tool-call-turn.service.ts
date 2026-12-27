import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { SecretKeptEvent } from "@repo/core/modules/flow-secret/domain/flow-secret/secret-kept.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionProgramEndedEvent } from "@repo/core/modules/session/domain/session/session-program-ended.event";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  ToolCallService,
  type ToolCallsOwner,
} from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import { ToolHoldService } from "@repo/core/modules/tool/services/tool-hold/tool-hold.service";
import { ToolQuestionDeskService } from "@repo/core/modules/tool/services/tool-question-desk/tool-question-desk.service";

type TurnEvent =
  | TaskStateChangedEvent
  | FlowRunStoppedEvent
  | SessionProgramEndedEvent
  | SecretKeptEvent;

@EventsHandler(
  TaskStateChangedEvent,
  FlowRunStoppedEvent,
  SessionProgramEndedEvent,
  SecretKeptEvent,
)
@Injectable()
export class ToolCallTurnService implements IEventHandler<TurnEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly calls: ToolCallService,
    private readonly desk: ToolQuestionDeskService,
    private readonly holds: ToolHoldService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "tool" });
  }

  public async handle(event: TurnEvent): Promise<void> {
    if (event instanceof SecretKeptEvent) {
      this.desk.askAgainFor(event.name);
    } else if (event instanceof SessionProgramEndedEvent) {
      await this.stopAllOf({ kind: "session", id: event.sessionId });
    } else if (event instanceof FlowRunStoppedEvent) {
      await this.stopAllOf({ kind: "run", id: event.props.runId });
    } else if (event.state === "off") {
      const stopped = this.stopAllOf({ kind: "task", id: event.taskId });
      this.holds.forgetTask(event.taskId);
      await stopped;
    }
  }

  private async stopAllOf(owner: ToolCallsOwner): Promise<void> {
    try {
      await this.calls.stopAllOf(owner);
    } catch (error) {
      this.logger.error("the tool calls of a task could not be stopped", {
        owner: owner.id,
        err: error,
      });
    }
  }
}
