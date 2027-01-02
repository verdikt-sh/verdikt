import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  SKILL_USE_FIGURES_REPOSITORY,
  type SkillUseFiguresRepositoryPort,
} from "~/skill-uses/database/skill-use-figures.repository.port";
import { StorageService } from "~/storage/storage.service";

@Injectable()
export class StoredSkillUsesService implements OnModuleInit {
  public constructor(
    @Inject(SKILL_USE_FIGURES_REPOSITORY)
    private readonly figures: SkillUseFiguresRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "skill-uses",
      measure: () => this.figures.stored(this.accounts.organizationId()),
      shares: () => this.figures.shares(this.accounts.organizationId()),
      preview: (limits) =>
        this.figures.leaving(this.accounts.organizationId(), {
          limits,
          now: this.clock.now(),
        }),
      prune: (limits, onDeleted) =>
        this.figures.deleteLeaving(this.accounts.organizationId(), {
          limits,
          now: this.clock.now(),
          onDeleted,
        }),
    });
  }
}
