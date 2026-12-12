import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";

import { ShareLoadCommandHandler } from "~/load/commands/share-load/share-load.command-handler";
import { StoreLoadHoursCommandHandler } from "~/load/commands/store-load-hours/store-load-hours.command-handler";
import { LoadFiguresRepository } from "~/load/database/load-figures.repository";
import { LoadSharingRepository } from "~/load/database/load-sharing.repository";
import { LOAD_DB } from "~/load/database/load.tables";
import { MemberLoadHourRepository } from "~/load/database/member-load-hour.repository";
import { LoadService } from "~/load/load.service";
import { StoredLoadService } from "~/load/stored-load.service";
import { StorageModule } from "~/storage/storage.module";

@Module({
  imports: [StorageModule],
  providers: [
    CoreDatabaseModule.provideTables(LOAD_DB),
    MemberLoadHourRepository,
    LoadSharingRepository,
    LoadFiguresRepository,
    LoadService,
    ShareLoadCommandHandler,
    StoredLoadService,
    StoreLoadHoursCommandHandler,
  ],
  exports: [LoadService],
})
export class LoadModule {}
