import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { MemberLoadHourRepository } from "~/load/database/member-load-hour.repository";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredLoadService implements OnModuleInit {
  public constructor(
    private readonly hours: MemberLoadHourRepository,
    private readonly clock: ClockService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "load",
      measure: () => this.hours.stored(),
      preview: (limits) =>
        this.hours.leaving({ limits, now: this.clock.now() }),
      prune: (limits) =>
        this.hours.deleteLeaving({ limits, now: this.clock.now() }),
    });
  }
}
