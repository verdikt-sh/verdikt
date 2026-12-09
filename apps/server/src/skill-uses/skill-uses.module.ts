import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { AppendSkillUsesCommandHandler } from "~/skill-uses/commands/append-skill-uses/append-skill-uses.command-handler";
import { SkillUseRepository } from "~/skill-uses/database/skill-use.repository";
import { SKILL_USES_DB } from "~/skill-uses/database/skill-uses.tables";

@Module({
  imports: [AccountsModule],
  providers: [
    CoreDatabaseModule.provideTables(SKILL_USES_DB),
    SkillUseRepository,
    AppendSkillUsesCommandHandler,
  ],
})
export class SkillUsesModule {}
