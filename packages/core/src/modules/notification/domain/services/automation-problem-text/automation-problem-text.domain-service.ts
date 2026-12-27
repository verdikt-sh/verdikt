import { Injectable } from "@nestjs/common";
import { cutOnWord, onOneLine } from "@repo/core/libs/text/short-text";
import type {
  AutomationNotificationTarget,
  Notification,
} from "@repo/core/modules/notification/domain/notification/notification.types";
import { NOTIFICATION_BODY_LIMIT } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";

export interface AutomationProblemText {
  automation: string;
  happens: string;
  body: string;
  target: AutomationNotificationTarget;
  sound: boolean;
}

@Injectable()
export class AutomationProblemTextDomainService {
  public idOf(target: AutomationNotificationTarget): string {
    return target.kind === "automation"
      ? `automation:${target.automationId}`
      : `held-run:${target.automationId}`;
  }

  public told({
    automation,
    happens,
    body,
    target,
    sound,
  }: AutomationProblemText): Notification {
    return {
      id: this.idOf(target),
      kind: "needs-you",
      title: automation,
      subtitle: happens,
      body: cutOnWord(onOneLine(body), NOTIFICATION_BODY_LIMIT),
      target,
      sound,
    };
  }
}
