import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { SendRulesChangedEvent } from "~/sending/domain/send-rules-changed.event";
import { StorageAlertChangedEvent } from "~/storage/domain/storage-alert/storage-alert-changed.event";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import {
  SYNC_REPOSITORY,
  type SyncRepositoryPort,
} from "~/sync/database/sync.repository.port";

type StorageChange =
  | StorageAlertChangedEvent
  | StorageChangedEvent
  | SendRulesChangedEvent;

@EventsHandler(
  StorageAlertChangedEvent,
  StorageChangedEvent,
  SendRulesChangedEvent,
)
@Injectable()
export class StorageChangedEventHandler implements IEventHandler<StorageChange> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(SYNC_REPOSITORY) private readonly sync: SyncRepositoryPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async handle(event: StorageChange): Promise<void> {
    try {
      await this.sync.storageChanged(event.organizationId);
    } catch (error) {
      this.logger.warn("a storage change could not be announced", {
        err: error,
      });
    }
  }
}
