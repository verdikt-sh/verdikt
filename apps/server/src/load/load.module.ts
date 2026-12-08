import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { StoreLoadHoursCommandHandler } from "~/load/commands/store-load-hours/store-load-hours.command-handler";
import { LOAD_DB } from "~/load/database/load.tables";
import { MemberLoadHourRepository } from "~/load/database/member-load-hour.repository";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(LOAD_DB),
    MemberLoadHourRepository,
    StoreLoadHoursCommandHandler,
  ],
})
export class LoadModule {}
