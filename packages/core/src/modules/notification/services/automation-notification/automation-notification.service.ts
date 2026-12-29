import { Injectable } from "@nestjs/common";
import type { AutomationNotificationTarget } from "@repo/core/modules/notification/domain/notification/notification.types";
import {
  type AutomationMissedText,
  type AutomationProblemText,
  AutomationProblemTextDomainService,
} from "@repo/core/modules/notification/domain/services/automation-problem-text/automation-problem-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";

export type AutomationProblem = Omit<AutomationProblemText, "sound">;

export type AutomationMissed = Omit<AutomationMissedText, "sound">;

@Injectable()
export class AutomationNotificationService {
  public constructor(
    private readonly texts: AutomationProblemTextDomainService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  public async tell(problem: AutomationProblem): Promise<void> {
    if (!(await this.delivery.isWanted("automation-held"))) {
      return;
    }
    await this.delivery.deliver({
      event: "automation-held",
      detail: problem.body,
      ask: null,
      notification: this.texts.told({
        ...problem,
        sound: await this.delivery.sound(),
      }),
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
}
