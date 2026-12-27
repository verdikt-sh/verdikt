import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionViewedEvent } from "@repo/core/modules/session/domain/session/session-viewed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const UNTITLED_SESSION = "Session";

type SessionCall = SessionReplyFinishedEvent | SessionInputNeededEvent;

@EventsHandler(
  SessionReplyFinishedEvent,
  SessionInputNeededEvent,
  SessionViewedEvent,
)
@Injectable()
export class SessionNotificationService implements IEventHandler<
  SessionCall | SessionViewedEvent
> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly preferences: PreferenceService,
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    private readonly clock: ClockService,
    private readonly flows: FlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: SessionCall | SessionViewedEvent): Promise<void> {
    if (event instanceof SessionViewedEvent) {
      await this.delivery.clear({
        kind: "session",
        sessionId: event.sessionId,
      });
      return;
    }
    const questionId =
      event instanceof SessionInputNeededEvent ? event.toolQuestionId : null;
    try {
      await (questionId === null
        ? this.notify(event)
        : this.delivery.inOrder(questionId, () => this.notify(event)));
    } catch (error) {
      this.logger.error("a session notification could not be prepared", {
        sessionId: event.sessionId,
        err: error,
      });
    }
  }

  private async notify(event: SessionCall): Promise<void> {
    const finished = event instanceof SessionReplyFinishedEvent;
    const wanted = await this.preferences.get(
      finished ? "notifyReplyFinished" : "notifyNeedsYou",
    );
    if (
      !wanted ||
      (finished && (await this.flows.movedOnFrom(event.sessionId)))
    ) {
      return;
    }
    const [session, task, variant, sound] = await Promise.all([
      this.sessions.titleOf(event.sessionId),
      this.tasks.titleOf(event.taskId),
      this.flows.itemLabelOf({ sessionId: event.sessionId }),
      this.delivery.sound(),
    ]);
    const named = {
      taskId: event.taskId,
      sessionId: event.sessionId,
      task: task ?? "",
      session: session ?? UNTITLED_SESSION,
      variant,
      sound,
    };
    await this.delivery.deliver(
      event instanceof SessionReplyFinishedEvent
        ? this.texts.replyFinished({
            ...named,
            id: `reply-finished:${event.sessionId}:${uuidV7(this.clock.now())}`,
            lastMessage: event.lastMessage,
          })
        : this.texts.inputNeeded({
            ...named,
            id: this.delivery.neededId(
              event.sessionId,
              event.toolQuestionId ?? uuidV7(this.clock.now()),
            ),
            ask: event.ask,
            request: event.request,
          }),
    );
  }
}
