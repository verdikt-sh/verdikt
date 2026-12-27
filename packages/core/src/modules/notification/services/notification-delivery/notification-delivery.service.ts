import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type Notification,
  type NotificationScope,
  type NotificationTarget,
  NOTIFIER_PORT,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class NotificationDeliveryService {
  private readonly logger: LoggerPort;
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
    private readonly preferences: PreferenceService,
    private readonly tasks: TaskService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public neededId(sessionId: string, key: string): string {
    return `needs-you:${sessionId}:${key}`;
  }

  public sound(): Promise<boolean> {
    return this.preferences.get("notificationSound");
  }

  public inOrder(key: string, work: () => Promise<void>): Promise<void> {
    return this.turns.run(key, work);
  }

  public async deliver(notification: Notification): Promise<void> {
    try {
      if (await this.isOfTaskOff(notification.target)) {
        return;
      }
      await this.notifier.notify(notification);
    } catch (error) {
      this.logger.warn("a notification could not be delivered", {
        kind: notification.kind,
        err: error,
      });
    }
  }

  public async clear(scope: NotificationScope): Promise<void> {
    try {
      await this.notifier.clear(scope);
    } catch (error) {
      this.logger.warn("the notifications could not be cleared", {
        scope,
        err: error,
      });
    }
  }

  private async isOfTaskOff(target: NotificationTarget): Promise<boolean> {
    return (
      (target.kind === "session" || target.kind === "step") &&
      (await this.tasks.stateOf(target.taskId)) === "off"
    );
  }
}
