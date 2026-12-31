import { Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import { StorageLimitChangedEvent } from "~/storage/domain/storage-limit-changed.event";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StorageTickService } from "~/storage/storage-tick.service";

@EventsHandler(StorageLimitChangedEvent)
@Injectable()
export class StorageLimitChangedEventHandler implements IEventHandler<StorageLimitChangedEvent> {
  public constructor(
    private readonly tick: StorageTickService,
    private readonly hold: StorageHoldService,
    private readonly accounts: AccountsService,
    private readonly events: EventBus,
  ) {}

  public async handle(_event: StorageLimitChangedEvent): Promise<void> {
    await this.hold.mark();
    await this.tick.measureAgain();
    this.events.publish(
      new StorageChangedEvent(this.accounts.organizationId()),
    );
  }
}
