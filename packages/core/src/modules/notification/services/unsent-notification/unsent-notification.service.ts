import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TroubleTextDomainService } from "@repo/core/modules/notification/domain/services/trouble-text/trouble-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { WritesRefusedEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-refused.event";
import { WritesSettledEvent } from "@repo/core/modules/sync/domain/unsent-write/writes-settled.event";

type UnsentEvent = WritesRefusedEvent | WritesSettledEvent;

@EventsHandler(WritesRefusedEvent, WritesSettledEvent)
@Injectable()
export class UnsentNotificationService implements IEventHandler<UnsentEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly servers: ServerService,
    private readonly texts: TroubleTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: UnsentEvent): Promise<void> {
    const { orgId } = event;
    const id = this.texts.workUnsentId(orgId);
    try {
      await this.delivery.inOrder(id, async () => {
        await this.delivery.clear({ kind: "notification", id });
        if (event instanceof WritesRefusedEvent) {
          await this.told(event);
        }
      });
    } catch (error) {
      this.logger.error("the work a server refused could not be told", {
        orgId,
        err: error,
      });
    }
  }

  private async told({ orgId, count }: WritesRefusedEvent): Promise<void> {
    if (!(await this.delivery.isWanted("work-unsent"))) {
      return;
    }
    const [connection, sound] = await Promise.all([
      this.servers.connection(orgId),
      this.delivery.sound(),
    ]);
    await this.delivery.deliver({
      event: "work-unsent",
      detail: null,
      ask: null,
      notification: this.texts.workUnsent({
        orgId,
        organisation: connection?.session.organisation ?? "",
        count,
        sound,
      }),
    });
  }
}
