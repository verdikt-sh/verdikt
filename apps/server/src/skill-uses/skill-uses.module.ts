import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { AppendFlowStepStartsCommandHandler } from "~/skill-uses/commands/append-flow-step-starts/append-flow-step-starts.command-handler";
import { AppendSkillUsesCommandHandler } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.command-handler";
import { FlowStepStartRepository } from "~/skill-uses/database/flow-step-start.repository";
import { FLOW_STEP_START_REPOSITORY } from "~/skill-uses/database/flow-step-start.repository.port";
import { SkillUseFiguresRepository } from "~/skill-uses/database/skill-use-figures.repository";
import { SKILL_USE_FIGURES_REPOSITORY } from "~/skill-uses/database/skill-use-figures.repository.port";
import { SkillUseRepository } from "~/skill-uses/database/skill-use.repository";
import { SKILL_USE_REPOSITORY } from "~/skill-uses/database/skill-use.repository.port";
import { SKILL_USES_DB } from "~/skill-uses/database/skill-uses.tables";
import { FlowStartDomainService } from "~/skill-uses/domain/flow-start/flow-start.domain-service";
import { SkillUsesService } from "~/skill-uses/skill-uses.service";
import { StoredSkillUsesService } from "~/skill-uses/stored-skill-uses.service";
import { StorageModule } from "~/storage/storage.module";

@Module({
  imports: [AccountsModule, StorageModule],
  providers: [
    CoreDatabaseModule.provideTables(SKILL_USES_DB),
    { provide: SKILL_USE_REPOSITORY, useClass: SkillUseRepository },
    { provide: FLOW_STEP_START_REPOSITORY, useClass: FlowStepStartRepository },
    {
      provide: SKILL_USE_FIGURES_REPOSITORY,
      useClass: SkillUseFiguresRepository,
    },
    FlowStartDomainService,
    SkillUsesService,
    StoredSkillUsesService,
    AppendSkillUsesCommandHandler,
    AppendFlowStepStartsCommandHandler,
  ],
  exports: [SkillUsesService],
})
export class SkillUsesModule {}
