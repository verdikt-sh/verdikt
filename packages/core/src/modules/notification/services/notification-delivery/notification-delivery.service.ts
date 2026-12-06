import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type Notification,
  NOTIFIER_PORT,
  type NotifierPort,
} from "@repo/core/modules/notification/adapters/notifier/notifier.port";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

@Injectable()
export class NotificationDeliveryService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
    private readonly preferences: PreferenceService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public sound(): Promise<boolean> {
    return this.preferences.get("notificationSound");
  }

  public async deliver(notification: Notification): Promise<void> {
    try {
      await this.notifier.notify(notification);
    } catch (error) {
      this.logger.warn("a notification could not be delivered", {
        kind: notification.kind,
        err: error,
      });
    }
  }

  public async clearSession(sessionId: string): Promise<void> {
    try {
      await this.notifier.clearSession(sessionId);
    } catch (error) {
      this.logger.warn("the notifications of a session could not be cleared", {
        sessionId,
        err: error,
      });
    }
  }
}
