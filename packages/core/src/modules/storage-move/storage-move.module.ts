import { Module } from "@nestjs/common";
import { CoreConversationDownloadModule } from "@repo/core/modules/conversation-download/conversation-download.module";
import { CoreConversationUploadModule } from "@repo/core/modules/conversation-upload/conversation-upload.module";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import {
  STORAGE_MOVE_DB,
  STORAGE_MOVE_DURABLE_WRITES,
} from "@repo/core/modules/storage-move/database/storage-move.tables";
import { StorageMoveRepository } from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository";
import { STORAGE_MOVE_REPOSITORY } from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import { MoveChecksDomainService } from "@repo/core/modules/storage-move/domain/services/move-checks/move-checks.domain-service";
import { ServerDeletionDomainService } from "@repo/core/modules/storage-move/domain/services/server-deletion/server-deletion.domain-service";
import { ArchivedTasksService } from "@repo/core/modules/storage-move/services/archived-tasks/archived-tasks.service";
import { ConversationMoveService } from "@repo/core/modules/storage-move/services/conversation-move/conversation-move.service";
import { ConversationSendingService } from "@repo/core/modules/storage-move/services/conversation-sending/conversation-sending.service";
import { DocumentMoveService } from "@repo/core/modules/storage-move/services/document-move/document-move.service";
import { MoveRuleService } from "@repo/core/modules/storage-move/services/move-rule/move-rule.service";
import { MoveSourceService } from "@repo/core/modules/storage-move/services/move-source/move-source.service";
import { MovedItemsService } from "@repo/core/modules/storage-move/services/moved-items/moved-items.service";
import { MovedMarksService } from "@repo/core/modules/storage-move/services/moved-marks/moved-marks.service";
import { ProvenFilesService } from "@repo/core/modules/storage-move/services/proven-files/proven-files.service";
import { ServerKeepingService } from "@repo/core/modules/storage-move/services/server-keeping/server-keeping.service";
import { StorageMoveStepService } from "@repo/core/modules/storage-move/services/storage-move-step/storage-move-step.service";
import { StorageMovingService } from "@repo/core/modules/storage-move/services/storage-moving/storage-moving.service";
import { StorageMoveService } from "@repo/core/modules/storage-move/storage-move.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreDeviceStorageModule,
    CoreTaskModule,
    CoreSessionModule,
    CoreWorktreeModule,
    CoreConversationUploadModule,
    CoreConversationDownloadModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(STORAGE_MOVE_DB),
    CoreDatabaseModule.provideDurableWrites(STORAGE_MOVE_DURABLE_WRITES),
    { provide: STORAGE_MOVE_REPOSITORY, useClass: StorageMoveRepository },
    MoveChecksDomainService,
    ServerDeletionDomainService,
    ArchivedTasksService,
    ServerKeepingService,
    ProvenFilesService,
    ConversationSendingService,
    ConversationMoveService,
    DocumentMoveService,
    MoveRuleService,
    MovedItemsService,
    MovedMarksService,
    StorageMoveStepService,
    StorageMovingService,
    MoveSourceService,
    StorageMoveService,
  ],
  exports: [StorageMoveService],
})
export class CoreStorageMoveModule {}
