import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { ReportFrictionsCommandHandler } from "~/frictions/commands/report-frictions/report-frictions.command-handler";
import { FrictionRepository } from "~/frictions/database/friction.repository";
import { FRICTION_REPOSITORY } from "~/frictions/database/friction.repository.port";
import { FRICTIONS_DB } from "~/frictions/database/frictions.tables";

@Module({
  imports: [AccountsModule],
  providers: [
    CoreDatabaseModule.provideTables(FRICTIONS_DB),
    { provide: FRICTION_REPOSITORY, useClass: FrictionRepository },
    ReportFrictionsCommandHandler,
  ],
})
export class FrictionsModule {}
