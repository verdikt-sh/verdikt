import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import {
  MEMBER_LOAD_HOUR_REPOSITORY,
  type MemberLoadHourRepositoryPort,
} from "~/load/database/member-load-hour.repository.port";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredLoadService implements OnModuleInit {
  public constructor(
    @Inject(MEMBER_LOAD_HOUR_REPOSITORY)
    private readonly hours: MemberLoadHourRepositoryPort,
    private readonly clock: ClockService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "load",
      measure: () => this.hours.stored(),
      shares: () => this.hours.shares(),
      preview: (limits) =>
        this.hours.leaving({ limits, now: this.clock.now() }),
      prune: (limits, onDeleted) =>
        this.hours.deleteLeaving({
          limits,
          now: this.clock.now(),
          onDeleted,
        }),
    });
  }
}
