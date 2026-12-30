import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import {
  WatchedSet,
  type WatchFilledOptions,
} from "@repo/core/libs/async/watched-set";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  NOTIFIER_PORT,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { NOTIFICATION_EVENTS } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import type {
  NotificationScope,
  ToldNotification,
} from "@repo/core/modules/notification/domain/notification/notification.types";
import type { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { HeldNotificationService } from "@repo/core/modules/notification/services/held-notification/held-notification.service";
import { NotificationAnswerService } from "@repo/core/modules/notification/services/notification-answer/notification-answer.service";
import { NotificationPlaceService } from "@repo/core/modules/notification/services/notification-place/notification-place.service";
import { NotifierToolMessageService } from "@repo/core/modules/notification/services/notifier-tool-message/notifier-tool-message.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  CHOICE_OUTPUT,
  type NotifierTool,
  REPLY_OUTPUT,
  type ToolCallEnded,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import { isInNotificationScope } from "@repo/sdk/electron-bridge";

export const OPEN_WAITS_AT_MOST = 20;

const TEST_WAIT_MS = 10 * 60_000;

export const TOOL_MISSING = "The tool is gone.";
export const TOOL_NOT_TRUSTED = "Its script changed since you trusted it.";
export const ANSWERS_OFF = "You turned off this kind of answer for the tool.";

export interface SendToToolInput {
  tool: NotifierToolAggregate;
  told: ToldNotification;
  repoId: string | null;
  isOnDevice: boolean;
}

class Sending {
  public readonly toolName: string;
  public readonly told: ToldNotification;
  public readonly repoId: string | null;
  public readonly isOnDevice: boolean;
  public isLaunched = false;
  private callId: string | null = null;
  private closed = false;

  public constructor({ tool, told, repoId, isOnDevice }: SendToToolInput) {
    this.toolName = tool.name;
    this.told = told;
    this.repoId = repoId;
    this.isOnDevice = isOnDevice;
  }

  public isClosed(): boolean {
    return this.closed;
  }

  public close(): string | null {
    this.closed = true;
    return this.callId;
  }

  public ranBy(callId: string): void {
    this.callId = callId;
  }
}

@Injectable()
export class NotifierToolSendService implements OnModuleDestroy {
  private readonly logger: LoggerPort;
  private readonly sendings = new Set<Sending>();
  private readonly waits = new WatchedSet<Sending>();
  private readonly testEnds = new Set<ClockTimer>();

  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
    private readonly tools: ToolService,
    private readonly places: NotificationPlaceService,
    private readonly held: HeldNotificationService,
    private readonly messages: NotifierToolMessageService,
    private readonly answers: NotificationAnswerService,
    private readonly texts: NotificationTextDomainService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public onModuleDestroy(): void {
    for (const timer of this.testEnds) {
      timer.cancel();
    }
    this.testEnds.clear();
  }

  public async send(input: SendToToolInput): Promise<void> {
    const sending = this.begun(input);
    if (!input.tool.waitsUntilAway) {
      await this.launched(sending, input.tool);
      return;
    }
    await this.held.sendOnceAway({
      needsUser: this.needsUser(sending),
      isOver: () => sending.isClosed(),
      send: () => this.released(sending),
      drop: () => {
        this.over(sending);
      },
    });
  }

  public async sendTest(
    input: Pick<SendToToolInput, "tool" | "told">,
  ): Promise<void> {
    await this.close(
      ({ toolName, told }) =>
        toolName === input.tool.name && told.ask?.kind === "test",
    );
    await this.launched(
      this.begun({ ...input, repoId: null, isOnDevice: false }),
      input.tool,
    );
    const timer = this.clock.timer(
      new Date(this.clock.now().getTime() + TEST_WAIT_MS),
      () => {
        this.testEnds.delete(timer);
        void this.close(({ told }) => told === input.told);
      },
    );
    this.testEnds.add(timer);
  }

  public async clear(scope: NotificationScope): Promise<void> {
    await this.close(
      (sending) =>
        isInNotificationScope(sending.told.notification, scope) &&
        (scope.kind !== "session" ||
          (!sending.isLaunched && !this.needsUser(sending))),
    );
  }

  public async sessionWentOn(sessionId: string): Promise<void> {
    await this.close(({ isLaunched, told: { event, ask, notification } }) =>
      isLaunched
        ? ask?.kind === "reply" && ask.sessionId === sessionId
        : event !== "tool-ask" &&
          isInNotificationScope(notification, { kind: "session", sessionId }),
    );
  }

  public async settingsChanged(name: string): Promise<void> {
    const tool = await this.places.find(name);
    await this.close(
      (sending) =>
        sending.toolName === name &&
        (tool === null ||
          (this.waits.has(sending) && !this.isTaken(tool, sending))),
    );
  }

  public watchAwaitingAnswer(
    options: WatchFilledOptions,
  ): AsyncGenerator<boolean> {
    return this.waits.watchFilled(options);
  }

  public watchHeld(options: WatchFilledOptions): AsyncGenerator<boolean> {
    return this.held.watchHeld(options);
  }

  private begun(input: SendToToolInput): Sending {
    const sending = new Sending(input);
    this.sendings.add(sending);
    return sending;
  }

  private over(sending: Sending): void {
    this.sendings.delete(sending);
    this.waits.delete(sending);
  }

  private needsUser({ told: { event } }: Sending): boolean {
    return NOTIFICATION_EVENTS[event].group === "needs-you";
  }

  private isTaken(
    tool: NotifierToolAggregate,
    { told: { ask } }: Sending,
  ): boolean {
    return ask !== null && tool.takes(ask);
  }

  private async released(sending: Sending): Promise<void> {
    const { told, repoId, toolName } = sending;
    try {
      const tool = await this.places.find(toolName);
      if (
        tool === null ||
        !tool.hears(told.event, repoId) ||
        !(await this.isStillAsked(told))
      ) {
        this.over(sending);
        return;
      }
      await this.launched(sending, tool);
    } catch (error) {
      await this.notSent(sending, error);
    }
  }

  private async isStillAsked({
    event,
    notification: { target },
  }: ToldNotification): Promise<boolean> {
    if (event !== "agent-ask" || target.kind !== "session") {
      return true;
    }
    const rights = await this.sessions.rightsOf(target.sessionId);
    return rights?.awaitsPerson === true;
  }

  private async launched(
    sending: Sending,
    settings: NotifierToolAggregate,
  ): Promise<void> {
    const { told, toolName: name } = sending;
    try {
      const [tool, mask] = await Promise.all([
        this.tools.notifierTool(name),
        this.messages.mask(),
      ]);
      const refusal = this.refusalOf(tool);
      if (tool === null || refusal !== null) {
        await this.fellBack(sending, refusal ?? TOOL_MISSING);
        return;
      }
      if (sending.isClosed()) {
        return;
      }
      const { event, given, waits } = this.messages.of({
        told,
        tool,
        mask,
        settings,
        mayWait: this.waits.size < OPEN_WAITS_AT_MOST,
      });
      sending.isLaunched = true;
      if (waits) {
        this.waits.add(sending);
      } else {
        this.sendings.delete(sending);
      }
      const call = await this.tools.tell({ name, event, given, waits });
      if (call === null) {
        await this.fellBack(sending, TOOL_NOT_TRUSTED);
        return;
      }
      sending.ranBy(call.callId);
      if (sending.isClosed()) {
        await this.tools.stop(call.callId);
      }
      void this.followed(sending, { waits, ended: call.ended });
    } catch (error) {
      await this.notSent(sending, error);
    }
  }

  private async followed(
    sending: Sending,
    { waits, ended }: { waits: boolean; ended: Promise<ToolCallEnded> },
  ): Promise<void> {
    try {
      const end = await ended;
      this.over(sending);
      if (sending.isClosed() || end.isStopped) {
        return;
      }
      if (end.status !== "passed") {
        await this.fellBack(sending, end.failure);
        return;
      }
      if (waits) {
        await this.brought(sending, end);
      }
    } catch (error) {
      this.over(sending);
      this.logger.error("the answer of a tool could not be taken", {
        tool: sending.toolName,
        event: sending.told.event,
        err: error,
      });
      await this.refused(sending, null);
    }
  }

  private async brought(
    sending: Sending,
    { outputs }: ToolCallEnded,
  ): Promise<void> {
    const { ask } = sending.told;
    if (ask === null) {
      return;
    }
    const { toolName: name } = sending;
    const tool = await this.places.find(name);
    if (tool?.takes(ask) !== true) {
      await this.refused(sending, ANSWERS_OFF);
      return;
    }
    const valueOf = (wanted: string): string | null =>
      outputs.find((output) => output.name === wanted)?.value ?? null;
    const taken = await this.answers.take({
      ask,
      tool: name,
      choice: valueOf(CHOICE_OUTPUT),
      reply: valueOf(REPLY_OUTPUT),
    });
    if (taken.kind === "refused") {
      await this.refused(sending, taken.reason);
    }
  }

  private refusalOf(tool: NotifierTool | null): string | null {
    if (tool === null) {
      return TOOL_MISSING;
    }
    return tool.problem ?? (tool.trust === "trusted" ? null : TOOL_NOT_TRUSTED);
  }

  private async notSent(sending: Sending, error: unknown): Promise<void> {
    this.logger.warn("a notification could not be sent to a tool", {
      tool: sending.toolName,
      event: sending.told.event,
      err: error,
    });
    await this.fellBack(sending, null);
  }

  private async fellBack(
    sending: Sending,
    failure: string | null,
  ): Promise<void> {
    const { toolName, told, isOnDevice } = sending;
    this.over(sending);
    this.logger.info("a tool did not send a notification", {
      tool: toolName,
      event: told.event,
      failure,
    });
    if (!sending.isClosed() && !isOnDevice && told.ask?.kind !== "test") {
      await this.shown(told.notification);
    }
  }

  private async refused(
    { toolName, told }: Sending,
    reason: string | null,
  ): Promise<void> {
    if (told.ask?.kind !== "test") {
      await this.shown(
        this.texts.answerNotTaken({
          notification: told.notification,
          tool: toolName,
          reason,
        }),
      );
    }
  }

  private async shown(
    notification: ToldNotification["notification"],
  ): Promise<void> {
    try {
      await this.notifier.notify(notification);
    } catch (error) {
      this.logger.warn("a notification could not be delivered", {
        kind: notification.kind,
        err: error,
      });
    }
  }

  private async close(isOver: (sending: Sending) => boolean): Promise<void> {
    const closed = [...this.sendings].filter(isOver);
    const callIds = closed.flatMap((sending) => {
      this.over(sending);
      return sending.close() ?? [];
    });
    this.held.forgetOver();
    await Promise.all(callIds.map((callId) => this.tools.stop(callId)));
  }
}
