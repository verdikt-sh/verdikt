import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  FRICTION_REPOSITORY,
  type FrictionRepositoryPort,
} from "~/frictions/database/friction.repository.port";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredFrictionsService implements OnModuleInit {
  public constructor(
    @Inject(FRICTION_REPOSITORY)
    private readonly frictions: FrictionRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "frictions",
      measure: () => this.frictions.stored(this.accounts.organizationId()),
      shares: () => this.frictions.shares(this.accounts.organizationId()),
      preview: (limits) =>
        this.frictions.leaving(this.accounts.organizationId(), {
          limits,
          now: this.clock.now(),
        }),
      prune: (limits, onDeleted) =>
        this.frictions.deleteLeaving(this.accounts.organizationId(), {
          limits,
          now: this.clock.now(),
          onDeleted,
        }),
    });
  }
}
