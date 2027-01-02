import { Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import { StoragePolicyChangedEvent } from "~/storage/domain/storage-policy-changed.event";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StoragePruningService } from "~/storage/storage-pruning.service";
import { StorageTickService } from "~/storage/storage-tick.service";

@EventsHandler(StoragePolicyChangedEvent)
@Injectable()
export class StoragePolicyChangedEventHandler implements IEventHandler<StoragePolicyChangedEvent> {
  public constructor(
    private readonly pruning: StoragePruningService,
    private readonly tick: StorageTickService,
    private readonly hold: StorageHoldService,
    private readonly accounts: AccountsService,
    private readonly events: EventBus,
  ) {}

  public async handle({ kind }: StoragePolicyChangedEvent): Promise<void> {
    await this.hold.mark();
    await this.pruning.prune(kind);
    await this.tick.measureAgain();
    this.events.publish(
      new StorageChangedEvent(this.accounts.organizationId()),
    );
  }
}
