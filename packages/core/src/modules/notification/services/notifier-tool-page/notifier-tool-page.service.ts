import { Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { AddNotifierToolResponseDto } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.response.dto";
import type { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import type {
  GetNotificationPlacesResponseDto,
  NotifierToolResponseDto,
  OfferedNotifierToolResponseDto,
} from "@repo/core/modules/notification/queries/get-notification-places/get-notification-places.response.dto";
import type { SentNotificationResponseDto } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.response.dto";
import { CONFIRM_CHOICES } from "@repo/core/modules/notification/services/notification-answer/notification-answer.service";
import { NotificationPlaceService } from "@repo/core/modules/notification/services/notification-place/notification-place.service";
import { TEST_EVENT } from "@repo/core/modules/notification/services/notifier-tool-message/notifier-tool-message.service";
import { NotifierToolSendService } from "@repo/core/modules/notification/services/notifier-tool-send/notifier-tool-send.service";
import {
  CAN_REPLY_INPUT,
  CHOICE_OUTPUT,
  CHOICES_INPUT,
  type NotificationCall,
  type NotifierTool,
  REPLY_OUTPUT,
  ToolService,
} from "@repo/core/modules/tool/tool.service";

const SENT_SHOWN = 20;
const TITLE_INPUT = "title";

@Injectable()
export class NotifierToolPageService {
  public constructor(
    private readonly places: NotificationPlaceService,
    private readonly sending: NotifierToolSendService,
    private readonly tools: ToolService,
    private readonly texts: NotificationTextDomainService,
    private readonly clock: ClockService,
  ) {}

  public async all(): Promise<GetNotificationPlacesResponseDto> {
    const [deviceEvents, chosen, found, lastCalls] = await Promise.all([
      this.places.deviceEvents(),
      this.places.tools(),
      this.tools.notifierTools(),
      this.tools.lastNotificationCalls(),
    ]);
    const names = new Set(chosen.map(({ name }) => name));
    return {
      deviceEvents,
      tools: chosen.map((tool) =>
        this.toolOf(tool, {
          found: found.find(({ name }) => name === tool.name) ?? null,
          last: lastCalls.get(tool.name) ?? null,
        }),
      ),
      offered: found
        .filter(({ name }) => !names.has(name))
        .map((tool) => this.offeredOf(tool)),
    };
  }

  public async add(
    name: string,
    fingerprint: string,
  ): Promise<AddNotifierToolResponseDto> {
    if (!(await this.tools.trustNotifier(name, fingerprint))) {
      return { outcome: "changed" };
    }
    await this.places.add(name);
    return { outcome: "added" };
  }

  public async remove(name: string): Promise<void> {
    await this.places.remove(name);
    await this.sending.settingsChanged(name);
  }

  public async test(name: string): Promise<void> {
    const tool = await this.places.tool(name);
    await this.sending.sendTest({
      tool,
      told: {
        event: "step-ask",
        notification: this.texts.sample(uuidV7(this.clock.now())),
        detail: null,
        ask: { kind: "test", choices: [...CONFIRM_CHOICES] },
      },
    });
  }

  public async sent(name: string): Promise<SentNotificationResponseDto[]> {
    const calls = await this.tools.notificationCalls(name, SENT_SHOWN);
    return calls.map((call) => this.sentOf(call));
  }

  private toolOf(
    chosen: NotifierToolAggregate,
    {
      found,
      last,
    }: { found: NotifierTool | null; last: NotificationCall | null },
  ): NotifierToolResponseDto {
    const { mutedRepos, ...settings } = chosen.settings;
    return {
      name: chosen.name,
      ...settings,
      mutedRepos: [...mutedRepos],
      events: chosen.events(),
      found: found === null ? null : this.offeredOf(found),
      lastFailure:
        last !== null && this.outcomeOf(last) === "failed"
          ? {
              at: last.createdAt.toISOString(),
              reason: last.failure,
              isTest: last.event === TEST_EVENT,
            }
          : null,
    };
  }

  private offeredOf({
    name,
    description,
    trust,
    problem,
    fingerprint,
    secrets,
    canChoose,
    canReply,
  }: NotifierTool): OfferedNotifierToolResponseDto {
    return {
      name,
      description,
      trust,
      problem,
      fingerprint,
      secrets,
      canChoose,
      canReply,
    };
  }

  private sentOf(call: NotificationCall): SentNotificationResponseDto {
    const outcome = this.outcomeOf(call);
    const isOver = outcome === "sent";
    return {
      callId: call.id,
      event: call.event,
      isTest: call.event === TEST_EVENT,
      title: call.given.values[TITLE_INPUT]?.[0] ?? "",
      sentAt: call.createdAt.toISOString(),
      endedAt: call.endedAt?.toISOString() ?? null,
      outcome,
      failure: call.failure,
      choice: isOver ? this.outputOf(call, CHOICE_OUTPUT) : null,
      reply: isOver ? this.outputOf(call, REPLY_OUTPUT) : null,
    };
  }

  private outputOf(
    { outputs }: NotificationCall,
    wanted: string,
  ): string | null {
    return outputs.find(({ name }) => name === wanted)?.value ?? null;
  }

  private outcomeOf({
    status,
    ending,
    given,
  }: NotificationCall): SentNotificationResponseDto["outcome"] {
    if (status === "waiting" || status === "running") {
      return Object.hasOwn(given.values, CHOICES_INPUT) ||
        Object.hasOwn(given.values, CAN_REPLY_INPUT)
        ? "waiting"
        : "sending";
    }
    if (status === "passed") {
      return "sent";
    }
    return ending === "stopped" || ending === "interrupted" ? ending : "failed";
  }
}
