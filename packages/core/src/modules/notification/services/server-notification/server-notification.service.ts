import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TroubleTextDomainService } from "@repo/core/modules/notification/domain/services/trouble-text/trouble-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  type ServerConnection,
  ServerService,
} from "@repo/core/modules/server/server.service";

export const UNREACHABLE_TOLD_AFTER_MS = 60 * 60 * 1000;

const FIRED_LATE_MS = 60 * 1000;

interface UnreachableWait {
  cancel: () => void;
}

const ALREADY_TOLD: UnreachableWait = { cancel: () => undefined };

@EventsHandler(ServerStateChangedEvent)
@Injectable()
export class ServerNotificationService
  implements IEventHandler<ServerStateChangedEvent>, OnModuleDestroy
{
  private readonly logger: LoggerPort;
  private readonly waits = new Map<string, UnreachableWait>();
  private isClosed = false;

  public constructor(
    private readonly servers: ServerService,
    private readonly clock: ClockService,
    private readonly texts: TroubleTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public onModuleDestroy(): void {
    this.isClosed = true;
    for (const { cancel } of this.waits.values()) {
      cancel();
    }
    this.waits.clear();
  }

  public handle({ orgId }: ServerStateChangedEvent): Promise<void> {
    return this.logged(orgId, () => this.followed(orgId));
  }

  private async followed(orgId: string): Promise<void> {
    const connection = await this.servers.connection(orgId);
    if (connection?.link === "unreachable") {
      if (!this.waits.has(orgId)) {
        this.waitFor(orgId);
      }
      return;
    }
    const wait = this.waits.get(orgId);
    if (wait === undefined || connection?.link === "unchecked") {
      return;
    }
    wait.cancel();
    this.waits.delete(orgId);
    await this.delivery.clear({
      kind: "notification",
      id: this.texts.serverUnreachableId(orgId),
    });
  }

  private waitFor(orgId: string): void {
    if (this.isClosed) {
      return;
    }
    const due = this.clock.now().getTime() + UNREACHABLE_TOLD_AFTER_MS;
    const timer = this.clock.timer(new Date(due), () => {
      void this.logged(orgId, () => this.waited(orgId, due));
    });
    this.waits.set(orgId, {
      cancel: () => {
        timer.cancel();
      },
    });
  }

  private async waited(orgId: string, due: number): Promise<void> {
    if (!this.waits.has(orgId)) {
      return;
    }
    if (this.clock.now().getTime() - due > FIRED_LATE_MS) {
      this.waitFor(orgId);
      return;
    }
    this.waits.set(orgId, ALREADY_TOLD);
    const connection = await this.servers.connection(orgId);
    if (connection?.link === "unreachable") {
      await this.told(connection);
    }
  }

  private async told({ orgId, session }: ServerConnection): Promise<void> {
    if (!(await this.delivery.isWanted("server-unreachable"))) {
      return;
    }
    await this.delivery.deliver({
      event: "server-unreachable",
      detail: null,
      ask: null,
      notification: this.texts.serverUnreachable({
        orgId,
        organisation: session.organisation,
        sound: await this.delivery.sound(),
      }),
    });
  }

  private async logged(
    orgId: string,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await this.delivery.inOrder(this.texts.serverUnreachableId(orgId), work);
    } catch (error) {
      this.logger.error("a server out of reach could not be told", {
        orgId,
        err: error,
      });
    }
  }
}
