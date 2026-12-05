import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { ReportFrictionsCommandHandler } from "~/frictions/commands/report-frictions/report-frictions.command-handler";
import { FRICTIONS_DB } from "~/frictions/database/frictions.tables";

@Module({
  imports: [AccountsModule],
  providers: [
    CoreDatabaseModule.provideTables(FRICTIONS_DB),
    ReportFrictionsCommandHandler,
  ],
})
export class FrictionsModule {}
