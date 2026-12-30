import { Injectable } from "@nestjs/common";
import { cutOnWord } from "@repo/core/libs/text/short-text";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  NotificationAsk,
  ToldNotification,
} from "@repo/core/modules/notification/domain/notification/notification.types";
import type { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import {
  CAN_REPLY_INPUT,
  CHOICES_INPUT,
  type NotifierTool,
  type ToolGiven,
} from "@repo/core/modules/tool/tool.service";

export const TEST_EVENT = "test";

export const TOOL_TEXT_LIMIT = 3000;

export const TEXT_KEPT_HERE =
  "Verdikt cannot read its secrets, so it cannot hide them in this message. Open Verdikt to read it.";

export const TEST_WITHOUT_ANSWER = "This is a test. It needs no answer.";

const TOOL_TITLE_LIMIT = 300;
const NUL = "\u0000";

export type TextMask = ((text: string) => string) | null;

export interface NotifierToolMessage {
  event: string;
  given: ToolGiven;
  waits: boolean;
}

export interface NotifierToolMessageInput {
  told: ToldNotification;
  settings: NotifierToolAggregate;
  tool: NotifierTool;
  mask: TextMask;
  mayWait: boolean;
}

@Injectable()
export class NotifierToolMessageService {
  public constructor(private readonly secrets: FlowSecretService) {}

  public mask(): Promise<TextMask> {
    return this.secrets.textMask();
  }

  public of(input: NotifierToolMessageInput): NotifierToolMessage {
    const { told, mask } = input;
    const waits = this.waits(input);
    const { title, subtitle } = told.notification;
    const filled: Record<string, string[]> = {
      title: [
        mask === null
          ? "Verdikt"
          : cutOnWord(
              this.safe(
                [title, subtitle].filter((part) => part !== "").join(" · "),
                mask,
              ),
              TOOL_TITLE_LIMIT,
            ),
      ],
      text: [this.textOf(input, waits)],
      event: [this.eventOf(told)],
      ...(waits ? this.answersTo(told.ask) : {}),
    };
    return {
      event: this.eventOf(told),
      waits,
      given: {
        values: Object.fromEntries(
          input.tool.inputs.flatMap(({ name }) => {
            const values = filled[name] ?? null;
            return values === null ? [] : [[name, values]];
          }),
        ),
        arguments: [],
      },
    };
  }

  private waits(input: NotifierToolMessageInput): boolean {
    const {
      settings,
      tool,
      mask,
      mayWait,
      told: { ask },
    } = input;
    if (!mayWait || mask === null || ask === null || !settings.takes(ask)) {
      return false;
    }
    return ask.kind === "reply"
      ? tool.canReply
      : tool.canChoose &&
          ask.choices.length > 0 &&
          ask.choices.every((choice) => mask(choice) === choice) &&
          this.isShownWhole(input);
  }

  private isShownWhole({ told, mask }: NotifierToolMessageInput): boolean {
    return (
      (told.ask?.kind !== "tool-question" &&
        told.ask?.kind !== "command-question") ||
      this.safe(this.rawOf(told), mask).length <= TOOL_TEXT_LIMIT
    );
  }

  private textOf(
    { told, mask }: NotifierToolMessageInput,
    waits: boolean,
  ): string {
    if (mask === null) {
      return TEXT_KEPT_HERE;
    }
    return told.ask?.kind === "test" && !waits
      ? TEST_WITHOUT_ANSWER
      : cutOnWord(this.safe(this.rawOf(told), mask), TOOL_TEXT_LIMIT);
  }

  private rawOf({ detail, notification: { body } }: ToldNotification): string {
    return detail ?? body;
  }

  private answersTo(ask: NotificationAsk | null): Record<string, string[]> {
    if (ask === null) {
      return {};
    }
    return ask.kind === "reply"
      ? { [CAN_REPLY_INPUT]: ["true"] }
      : { [CHOICES_INPUT]: ask.choices };
  }

  private eventOf({ event, ask }: ToldNotification): string {
    return ask?.kind === "test" ? TEST_EVENT : event;
  }

  private safe(text: string, mask: TextMask): string {
    return (mask?.(text) ?? "").replaceAll(NUL, "").trim();
  }
}
