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

export type AutomationTriggerText = Omit<AutomationProblemText, "target"> & {
  automationId: string;
};

export interface AutomationMissedText {
  automationId: string;
  automation: string;
  happens: string;
  body: string;
  sound: boolean;
}

@Injectable()
export class AutomationProblemTextDomainService {
  public idOf(target: AutomationNotificationTarget): string {
    return target.kind === "automation"
      ? `automation:${target.automationId}`
      : `held-run:${target.automationId}`;
  }

  public triggerIdOf(automationId: string): string {
    return `automation-trigger:${automationId}`;
  }

  public trigger({
    automationId,
    ...text
  }: AutomationTriggerText): Notification {
    return {
      ...this.told({ ...text, target: { kind: "automation", automationId } }),
      id: this.triggerIdOf(automationId),
    };
  }

  public missed({
    automationId,
    automation,
    happens,
    body,
    sound,
  }: AutomationMissedText): Notification {
    return {
      id: `automation-missed:${automationId}`,
      kind: "step-failed",
      title: automation,
      subtitle: happens,
      body,
      target: { kind: "automation", automationId },
      sound,
    };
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
