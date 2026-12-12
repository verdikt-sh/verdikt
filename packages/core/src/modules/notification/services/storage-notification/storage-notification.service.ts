import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { StorageStatusReadEvent } from "@repo/core/modules/insights/domain/insights/storage-status-read.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  NOTIFIED_STORAGE_ALERT_REPOSITORY,
  type NotifiedStorageAlertRepositoryPort,
} from "@repo/core/modules/notification/database/notified-storage-alert/notified-storage-alert.repository.port";
import { NotifiedStorageAlertAggregate } from "@repo/core/modules/notification/domain/notified-storage-alert/notified-storage-alert.aggregate";
import { NotificationTextDomainService } from "@repo/core/modules/notification/domain/services/notification-text/notification-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import {
  SAY_STORAGE_ALERT,
  type SayStorageAlert,
} from "@repo/core/modules/notification/services/storage-notification/storage-alert-words.port";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";

@EventsHandler(StorageStatusReadEvent)
@Injectable()
export class StorageNotificationService implements IEventHandler<StorageStatusReadEvent> {
  private readonly logger: LoggerPort;
  private queue: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(NOTIFIED_STORAGE_ALERT_REPOSITORY)
    private readonly notified: NotifiedStorageAlertRepositoryPort,
    private readonly preferences: PreferenceService,
    private readonly server: ServerService,
    private readonly texts: NotificationTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    @Inject(SAY_STORAGE_ALERT)
    private readonly sayStorageAlert: SayStorageAlert,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public handle(event: StorageStatusReadEvent): Promise<void> {
    this.queue = this.queue.then(() => this.readOrLogged(event));
    return this.queue;
  }

  private async readOrLogged(event: StorageStatusReadEvent): Promise<void> {
    try {
      await this.read(event);
    } catch (error) {
      this.logger.error("the storage alerts could not be notified", {
        orgId: event.orgId,
        err: error,
      });
    }
  }

  private async read({ orgId, status }: StorageStatusReadEvent): Promise<void> {
    if (status.detail === null || status.detail.length === 0) {
      return;
    }
    const told = new Map(
      (await this.notified.ofOrganisation(orgId)).map(({ subject, since }) => [
        subject,
        since.getTime(),
      ]),
    );
    const fresh = status.detail.filter(
      ({ subject, since }) => told.get(subject) !== Date.parse(since),
    );
    await this.notified.save(
      fresh.map(({ subject, since }) =>
        NotifiedStorageAlertAggregate.of({
          orgId,
          subject,
          since: new Date(since),
        }),
      ),
    );
    if (fresh.length === 0 || !(await this.preferences.get("notifyStorage"))) {
      return;
    }
    const [connection, sound] = await Promise.all([
      this.server.connection(orgId),
      this.delivery.sound(),
    ]);
    for (const alert of fresh) {
      await this.delivery.deliver(
        this.texts.storage({
          ...this.sayStorageAlert(alert),
          subject: alert.subject,
          since: alert.since,
          orgId,
          organisation: connection?.session.organisation ?? "",
          sound,
        }),
      );
    }
  }
}
