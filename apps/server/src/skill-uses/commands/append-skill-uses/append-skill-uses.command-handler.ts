import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { isPersonalSkillUse } from "@repo/server-contract/shared-skill-use";

import { AccountsService } from "~/accounts/accounts.service";
import { AppendSkillUsesCommand } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.command";
import type { AppendSkillUsesResponseDto } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.response.dto";
import {
  SKILL_USE_REPOSITORY,
  type SkillUseRepositoryPort,
} from "~/skill-uses/database/skill-use.repository.port";
import { PersonalSkillUseException } from "~/skill-uses/domain/skill-uses.exceptions";
import { StorageService } from "~/storage/storage.service";

@CommandHandler(AppendSkillUsesCommand)
@Injectable()
export class AppendSkillUsesCommandHandler implements ICommandHandler<AppendSkillUsesCommand> {
  public constructor(
    @Inject(SKILL_USE_REPOSITORY)
    private readonly skillUses: SkillUseRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(StorageService)
    private readonly storage: Pick<StorageService, "keeps">,
  ) {}

  public async execute({
    props,
  }: AppendSkillUsesCommand): Promise<AppendSkillUsesResponseDto> {
    if (props.uses.some(isPersonalSkillUse)) {
      throw new PersonalSkillUseException();
    }
    if (!(await this.storage.keeps("skill-uses"))) {
      return { stored: 0 };
    }
    const stored = await this.skillUses.insertMany({
      organizationId: this.accounts.organizationId(),
      memberId: props.memberId,
      uses: props.uses,
      at: this.clock.now(),
    });
    return { stored };
  }
}
