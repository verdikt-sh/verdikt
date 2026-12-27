import { Injectable } from "@nestjs/common";
import type { AutomationNotificationTarget } from "@repo/core/modules/notification/domain/notification/notification.types";
import {
  type AutomationProblemText,
  AutomationProblemTextDomainService,
} from "@repo/core/modules/notification/domain/services/automation-problem-text/automation-problem-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

export type AutomationProblem = Omit<AutomationProblemText, "sound">;

@Injectable()
export class AutomationNotificationService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly texts: AutomationProblemTextDomainService,
    private readonly delivery: NotificationDeliveryService,
  ) {}

  public async tell(problem: AutomationProblem): Promise<void> {
    if (!(await this.preferences.get("notifyNeedsYou"))) {
      return;
    }
    await this.delivery.deliver(
      this.texts.told({
        ...problem,
        sound: await this.delivery.sound(),
      }),
    );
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
