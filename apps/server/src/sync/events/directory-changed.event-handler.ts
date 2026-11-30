import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import { MemberRenamedEvent } from "~/accounts/domain/member/member-renamed.event";
import { SyncRepository } from "~/sync/database/sync.repository";

@EventsHandler(MemberRenamedEvent)
@Injectable()
export class DirectoryChangedEventHandler implements IEventHandler<MemberRenamedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly sync: SyncRepository,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async handle(event: MemberRenamedEvent): Promise<void> {
    try {
      await this.sync.directoryChanged(event.organizationId);
    } catch (error) {
      this.logger.warn("a renamed member could not be announced", {
        err: error,
      });
    }
  }
}
