import { Inject, Injectable } from "@nestjs/common";
import {
  NOTIFIER_PORT,
  type NotificationPermission,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import type { AutomationNotificationTarget } from "@repo/core/modules/notification/domain/notification/notification.types";
import {
  type AutomationProblem,
  AutomationNotificationService,
} from "@repo/core/modules/notification/services/automation-notification/automation-notification.service";
import {
  QuietTaskService,
  type EndedRun,
  type QuietTaskSource,
} from "@repo/core/modules/notification/services/quiet-task/quiet-task.service";

export type { AutomationProblem, EndedRun, QuietTaskSource };
export type {
  Notification,
  NotificationPermission,
  NotificationTarget,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
export type { NotifierDelegates } from "@repo/core/modules/notification/adapters/notifier/delegated-notifier.adapter";

@Injectable()
export class NotificationService {
  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
    private readonly automations: AutomationNotificationService,
    private readonly quietTasks: QuietTaskService,
  ) {}

  public answerQuietTasksWith(source: QuietTaskSource): void {
    this.quietTasks.answerWith(source);
  }

  public tellAutomationProblem(problem: AutomationProblem): Promise<void> {
    return this.automations.tell(problem);
  }

  public automationProblemSettled(
    target: AutomationNotificationTarget,
  ): Promise<void> {
    return this.automations.settled(target);
  }

  public automationRemoved(automationId: string): Promise<void> {
    return this.automations.removed(automationId);
  }

  public test(): Promise<NotificationPermission> {
    return this.notifier.test();
  }

  public openSystemSettings(): Promise<void> {
    return this.notifier.openSystemSettings();
  }

  public permission(): NotificationPermission {
    return this.notifier.permission();
  }
}
