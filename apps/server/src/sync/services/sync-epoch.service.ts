import { randomUUIDv7 } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  SYNC_EPOCH_REPOSITORY,
  type SyncEpochRepositoryPort,
} from "~/sync/database/sync-epoch.repository.port";

@Injectable()
export class SyncEpochService {
  private opened = false;

  public constructor(
    @Inject(SYNC_EPOCH_REPOSITORY)
    private readonly epochs: SyncEpochRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async ensureOpen(): Promise<void> {
    if (this.opened) {
      return;
    }
    const organizationId = await this.accounts.findOrganizationId();
    if (organizationId === null) {
      return;
    }
    await this.epochs.open({
      organizationId,
      id: randomUUIDv7(),
      at: this.clock.now(),
    });
    this.opened = true;
  }
}
