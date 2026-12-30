import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ChildRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/child-run-ended.event";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowStepContinuedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-continued.event";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";

type RunEvent =
  | FlowAskClosedEvent
  | FlowStepStartedEvent
  | FlowStepContinuedEvent
  | ChildRunEndedEvent
  | FlowRunEndedEvent
  | FlowRunStoppedEvent;

type ClearingEvent = RunEvent | TaskStateChangedEvent;

@EventsHandler(
  FlowAskClosedEvent,
  FlowStepStartedEvent,
  FlowStepContinuedEvent,
  ChildRunEndedEvent,
  FlowRunEndedEvent,
  FlowRunStoppedEvent,
  TaskStateChangedEvent,
)
@Injectable()
export class StepClearanceService implements IEventHandler<ClearingEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    private readonly flows: FlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: ClearingEvent): Promise<void> {
    if (event instanceof TaskStateChangedEvent) {
      if (event.state === "off") {
        await this.delivery.clear({ kind: "task", taskId: event.taskId });
      }
      return;
    }
    const { runId } = event.props;
    try {
      await this.delivery.inOrder(runId, () => this.cleared(event));
    } catch (error) {
      this.logger.error("the notifications of a flow run could stay shown", {
        runId,
        err: error,
      });
    }
  }

  private async cleared(event: RunEvent): Promise<void> {
    const { runId } = event.props;
    if (event instanceof FlowAskClosedEvent) {
      await this.delivery.clear({
        kind: "notification",
        id: this.texts.suspendedId(event.props),
      });
      return;
    }
    if (event instanceof FlowRunStoppedEvent) {
      await this.delivery.clear({ kind: "run", runId });
      return;
    }
    if (
      event instanceof FlowStepStartedEvent &&
      (await this.flows.waitsOnFailedStep(runId))
    ) {
      return;
    }
    await this.delivery.clear({ kind: "failed-steps", runId });
  }
}
