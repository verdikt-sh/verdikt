import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { QuestionAskService } from "@repo/core/modules/notification/services/question-ask/question-ask.service";
import { SessionEndedEvent } from "@repo/core/modules/session/domain/session/session-ended.event";
import { SessionInputNeededEvent } from "@repo/core/modules/session/domain/session/session-input-needed.event";
import { SessionProgramFailedEvent } from "@repo/core/modules/session/domain/session/session-program-failed.event";
import { SessionPromptSubmittedEvent } from "@repo/core/modules/session/domain/session/session-prompt-submitted.event";
import { SessionReplyFailedEvent } from "@repo/core/modules/session/domain/session/session-reply-failed.event";
import { SessionReplyFinishedEvent } from "@repo/core/modules/session/domain/session/session-reply-finished.event";
import { SessionViewedEvent } from "@repo/core/modules/session/domain/session/session-viewed.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const UNTITLED_SESSION = "Session";

type SessionCall = SessionReplyFinishedEvent | SessionInputNeededEvent;

type SessionWentOn = SessionPromptSubmittedEvent | SessionEndedEvent;

type SessionFailure = SessionReplyFailedEvent | SessionProgramFailedEvent;

type SessionNews =
  | SessionCall
  | SessionViewedEvent
  | SessionWentOn
  | SessionFailure;

interface NamedCall {
  taskId: string;
  sessionId: string;
  task: string;
  session: string;
  variant: string | null;
  sound: boolean;
}

@EventsHandler(
  SessionReplyFinishedEvent,
  SessionInputNeededEvent,
  SessionViewedEvent,
  SessionPromptSubmittedEvent,
  SessionEndedEvent,
  SessionReplyFailedEvent,
  SessionProgramFailedEvent,
)
@Injectable()
export class SessionNotificationService implements IEventHandler<SessionNews> {
  private readonly logger: LoggerPort;
  private readonly toldFailed = new Set<string>();

  public constructor(
    private readonly sessions: SessionService,
    private readonly tasks: TaskService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    private readonly asks: QuestionAskService,
    private readonly clock: ClockService,
    private readonly flows: FlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: SessionNews): Promise<void> {
    if (event instanceof SessionViewedEvent) {
      await this.delivery.clear({
        kind: "session",
        sessionId: event.sessionId,
      });
      return;
    }
    if (
      event instanceof SessionPromptSubmittedEvent ||
      event instanceof SessionEndedEvent
    ) {
      await this.wentOn(event);
      return;
    }
    if (
      event instanceof SessionReplyFailedEvent ||
      event instanceof SessionProgramFailedEvent
    ) {
      await this.failed(event);
      return;
    }
    const questionId =
      event instanceof SessionInputNeededEvent ? event.toolQuestionId : null;
    try {
      await this.delivery.inOrder(questionId ?? event.sessionId, () =>
        this.notify(event),
      );
    } catch (error) {
      this.logger.error("a session notification could not be prepared", {
        sessionId: event.sessionId,
        err: error,
      });
    }
  }

  private async wentOn(event: SessionWentOn): Promise<void> {
    const { sessionId } = event;
    await this.delivery.inOrder(sessionId, async () => {
      await this.delivery.sessionWentOn(sessionId);
      if (event instanceof SessionPromptSubmittedEvent) {
        await this.failureCleared(sessionId);
      }
    });
  }

  private async failureCleared(sessionId: string): Promise<void> {
    if (this.toldFailed.delete(sessionId)) {
      await this.delivery.clear({
        kind: "notification",
        id: this.texts.agentFailedId(sessionId),
      });
    }
  }

  private async failed(event: SessionFailure): Promise<void> {
    const { sessionId } =
      event instanceof SessionProgramFailedEvent ? event.props : event;
    try {
      await this.delivery.inOrder(sessionId, () => this.tellFailed(event));
    } catch (error) {
      this.logger.error("a failed agent could not be told", {
        sessionId,
        err: error,
      });
    }
  }

  private async tellFailed(event: SessionFailure): Promise<void> {
    const crash =
      event instanceof SessionProgramFailedEvent ? event.props : null;
    const { taskId, sessionId } =
      event instanceof SessionProgramFailedEvent ? event.props : event;
    if (
      !(await this.delivery.isWanted("agent-failed")) ||
      (await this.flows.movedOnFrom(sessionId)) ||
      (crash !== null && (await this.flows.tellsFailureOf(sessionId, crash.at)))
    ) {
      return;
    }
    const notification = this.texts.agentFailed({
      ...(await this.named({ taskId, sessionId })),
      exit: crash?.exit ?? null,
      signInCommand:
        event instanceof SessionReplyFailedEvent ? event.signInCommand : null,
    });
    await this.failureCleared(sessionId);
    this.toldFailed.add(sessionId);
    await this.delivery.deliver({
      event: "agent-failed",
      detail: null,
      ask: null,
      notification,
    });
  }

  private notify(event: SessionCall): Promise<void> {
    return event instanceof SessionReplyFinishedEvent
      ? this.replyFinished(event)
      : this.inputNeeded(event);
  }

  private async replyFinished(event: SessionReplyFinishedEvent): Promise<void> {
    const { sessionId, lastMessage } = event;
    await this.delivery.sessionWentOn(sessionId);
    if (
      !(await this.delivery.isWanted("reply-finished")) ||
      (await this.flows.movedOnFrom(sessionId))
    ) {
      return;
    }
    await this.delivery.deliver({
      event: "reply-finished",
      detail: lastMessage,
      ask: { kind: "reply", sessionId },
      notification: this.texts.replyFinished({
        ...(await this.named(event)),
        id: `reply-finished:${sessionId}:${uuidV7(this.clock.now())}`,
        lastMessage,
      }),
    });
  }

  private async inputNeeded(event: SessionInputNeededEvent): Promise<void> {
    const { sessionId, toolQuestionId, commandQuestionId, ask, request } =
      event;
    const command =
      commandQuestionId === null
        ? null
        : this.asks.ofCommand(commandQuestionId, request);
    const questionId = toolQuestionId ?? commandQuestionId;
    const name: NotificationEventName =
      questionId === null ? "agent-ask" : "tool-ask";
    if (
      (commandQuestionId !== null && command === null) ||
      !(await this.delivery.isWanted(name))
    ) {
      return;
    }
    const id = this.delivery.neededId(
      sessionId,
      questionId ?? uuidV7(this.clock.now()),
    );
    await this.delivery.deliver({
      event: name,
      ...(toolQuestionId === null
        ? { ask: command?.ask ?? null, detail: command?.detail ?? request }
        : this.asks.ofTool(toolQuestionId, request)),
      notification: this.texts.inputNeeded({
        ...(await this.named(event)),
        id,
        ask,
        request,
      }),
    });
    void command?.closed.then(() =>
      this.delivery.clear({ kind: "notification", id }),
    );
  }

  private async named({
    taskId,
    sessionId,
  }: Pick<SessionCall, "taskId" | "sessionId">): Promise<NamedCall> {
    const [session, task, variant, sound] = await Promise.all([
      this.sessions.titleOf(sessionId),
      this.tasks.titleOf(taskId),
      this.flows.itemLabelOf({ sessionId }),
      this.delivery.sound(),
    ]);
    return {
      taskId,
      sessionId,
      task: task ?? "",
      session: session ?? UNTITLED_SESSION,
      variant,
      sound,
    };
  }
}
