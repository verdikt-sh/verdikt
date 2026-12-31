import { Injectable } from "@nestjs/common";
import type {
  AutomationNotificationTarget,
  Notification,
} from "@repo/core/modules/notification/domain/notification/notification.types";
import {
  type AutomationMissedText,
  type AutomationProblemText,
  AutomationProblemTextDomainService,
  type AutomationTriggerText,
} from "@repo/core/modules/notification/domain/services/automation-problem-text/automation-problem-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";

export type AutomationProblem = Omit<AutomationProblemText, "sound">;

export type AutomationTriggerProblem = Omit<AutomationTriggerText, "sound">;

export type AutomationMissed = Omit<AutomationMissedText, "sound">;

@Injectable()
export class AutomationNotificationService {
  public constructor(
    private readonly texts: AutomationProblemTextDomainService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  public tell(problem: AutomationProblem): Promise<void> {
    return this.tellHeld(problem.body, (sound) =>
      this.texts.told({ ...problem, sound }),
    );
  }

  public async tellTrigger(problem: AutomationTriggerProblem): Promise<void> {
    await this.triggerSettled(problem.automationId);
    await this.tellHeld(problem.body, (sound) =>
      this.texts.trigger({ ...problem, sound }),
    );
  }

  public triggerSettled(automationId: string): Promise<void> {
    return this.delivery.clear({
      kind: "notification",
      id: this.texts.triggerIdOf(automationId),
    });
  }

  public async tellMissed(missed: AutomationMissed): Promise<void> {
    if (!(await this.delivery.isWanted("automation-missed"))) {
      return;
    }
    const notification = this.texts.missed({
      ...missed,
      sound: await this.delivery.sound(),
    });
    await this.delivery.clear({ kind: "notification", id: notification.id });
    await this.delivery.deliver({
      event: "automation-missed",
      detail: null,
      ask: null,
      notification,
    });
  }

  public settled(target: AutomationNotificationTarget): Promise<void> {
    return this.delivery.clear({
      kind: "notification",
      id: this.texts.idOf(target),
    });
  }

  public removed(automationId: string): Promise<void> {
    return this.delivery.clear({ kind: "automation", automationId });
  }

  private async tellHeld(
    detail: string,
    notificationWith: (sound: boolean) => Notification,
  ): Promise<void> {
    if (!(await this.delivery.isWanted("automation-held"))) {
      return;
    }
    await this.delivery.deliver({
      event: "automation-held",
      detail,
      ask: null,
      notification: notificationWith(await this.delivery.sound()),
    });
  }
}
