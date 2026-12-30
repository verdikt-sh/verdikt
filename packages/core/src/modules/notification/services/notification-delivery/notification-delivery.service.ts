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
import type { NotificationEventName } from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import type { ToldNotification } from "@repo/core/modules/notification/domain/notification/notification.types";
import { NotificationPlaceService } from "@repo/core/modules/notification/services/notification-place/notification-place.service";
import { NotifierToolSendService } from "@repo/core/modules/notification/services/notifier-tool-send/notifier-tool-send.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const TOLD_WHILE_TASK_OFF: ReadonlySet<NotificationEventName> = new Set([
  "flow-interrupted",
]);

@Injectable()
export class NotificationDeliveryService {
  private readonly logger: LoggerPort;
  private readonly turns = new KeyedQueue();

  public constructor(
    @Inject(NOTIFIER_PORT) private readonly notifier: NotifierPort,
    private readonly places: NotificationPlaceService,
    private readonly tools: NotifierToolSendService,
    private readonly preferences: PreferenceService,
    private readonly tasks: TaskService,
    private readonly repos: RepoService,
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

  public isWanted(event: NotificationEventName): Promise<boolean> {
    return this.places.wants(event);
  }

  public async deliver(told: ToldNotification): Promise<void> {
    const { event, notification } = told;
    try {
      if (
        !TOLD_WHILE_TASK_OFF.has(event) &&
        (await this.isOfTaskOff(notification.target))
      ) {
        return;
      }
      const [isOnDevice, tools] = await Promise.all([
        this.places.deviceWants(event),
        this.places.toolsThatWant(event),
      ]);
      if (isOnDevice) {
        await this.shown(notification);
      }
      if (tools.length === 0) {
        return;
      }
      const repoId = await this.repoIdOf(notification.target);
      await Promise.all(
        tools
          .filter((tool) => tool.hears(event, repoId))
          .map((tool) => this.tools.send({ tool, told, repoId, isOnDevice })),
      );
    } catch (error) {
      this.logger.warn("a notification could not be delivered", {
        event,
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
    await this.settled(() => this.tools.clear(scope));
  }

  public sessionWentOn(sessionId: string): Promise<void> {
    return this.settled(() => this.tools.sessionWentOn(sessionId));
  }

  private async settled(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn("a tool could still wait for an answer", { err: error });
    }
  }

  private async shown(notification: Notification): Promise<void> {
    try {
      await this.notifier.notify(notification);
    } catch (error) {
      this.logger.warn("a notification could not be shown", {
        kind: notification.kind,
        err: error,
      });
    }
  }

  private async repoIdOf(target: NotificationTarget): Promise<string | null> {
    const identity =
      "taskId" in target ? await this.tasks.repoOf(target.taskId) : null;
    const repo = identity === null ? null : await this.repos.matching(identity);
    return repo?.id ?? null;
  }

  private async isOfTaskOff(target: NotificationTarget): Promise<boolean> {
    return (
      (target.kind === "session" ||
        target.kind === "step" ||
        target.kind === "task") &&
      (await this.tasks.stateOf(target.taskId)) === "off"
    );
  }
}
