import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { SkillUseFiguresRepository } from "~/skill-uses/database/skill-use-figures.repository";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredSkillUsesService implements OnModuleInit {
  public constructor(
    private readonly figures: SkillUseFiguresRepository,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "skill-uses",
      measure: () => this.figures.stored(this.accounts.organizationId()),
      preview: (limits) =>
        this.figures.leaving(this.accounts.organizationId(), {
          limits,
          now: this.clock.now(),
        }),
      prune: (limits) =>
        this.figures.deleteLeaving(this.accounts.organizationId(), {
          limits,
          now: this.clock.now(),
        }),
    });
  }
}
