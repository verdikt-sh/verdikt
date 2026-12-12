import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { AccountsModule } from "~/accounts/accounts.module";
import { ReportFrictionsCommandHandler } from "~/frictions/commands/report-frictions/report-frictions.command-handler";
import { FrictionRepository } from "~/frictions/database/friction.repository";
import { FRICTION_REPOSITORY } from "~/frictions/database/friction.repository.port";
import { FRICTIONS_DB } from "~/frictions/database/frictions.tables";
import { FrictionsService } from "~/frictions/frictions.service";
import { StoredFrictionsService } from "~/frictions/stored-frictions.service";
import { StorageModule } from "~/storage/storage.module";

@Module({
  imports: [AccountsModule, StorageModule],
  providers: [
    CoreDatabaseModule.provideTables(FRICTIONS_DB),
    { provide: FRICTION_REPOSITORY, useClass: FrictionRepository },
    StoredFrictionsService,
    ReportFrictionsCommandHandler,
    FrictionsService,
  ],
  exports: [FrictionsService],
})
export class FrictionsModule {}
