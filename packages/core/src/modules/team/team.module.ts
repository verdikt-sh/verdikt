import { Module } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { CommentService } from "@repo/core/modules/comment/comment.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { ShareableDocumentService } from "@repo/core/modules/shareable-document/shareable-document.service";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { TaskActivityService } from "@repo/core/modules/task-activity/task-activity.service";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { TaskService } from "@repo/core/modules/task/task.service";
import { BOARD_CATALOG_PORT } from "@repo/core/modules/team/adapters/board-catalog/board-catalog.port";
import { InMemoryBoardCatalogAdapter } from "@repo/core/modules/team/adapters/board-catalog/in-memory-board-catalog.adapter";
import { InMemoryMemberDocumentCopiesAdapter } from "@repo/core/modules/team/adapters/member-document-copies/in-memory-member-document-copies.adapter";
import {
  MEMBER_DOCUMENT_COPIES,
  type MemberDocumentCopiesPort,
} from "@repo/core/modules/team/adapters/member-document-copies/member-document-copies.port";
import { NodeMemberDocumentCopiesAdapter } from "@repo/core/modules/team/adapters/member-document-copies/node-member-document-copies.adapter";
import { PickUpMemberTaskCommandHandler } from "@repo/core/modules/team/commands/pick-up-member-task/pick-up-member-task.command-handler";
import { PutDownMemberTaskCommandHandler } from "@repo/core/modules/team/commands/put-down-member-task/put-down-member-task.command-handler";
import { WarmMemberTaskCommandHandler } from "@repo/core/modules/team/commands/warm-member-task/warm-member-task.command-handler";
import { MemberDocumentCopyRepository } from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository";
import { MEMBER_DOCUMENT_COPY_REPOSITORY } from "@repo/core/modules/team/database/member-document-copy/member-document-copy.repository.port";
import { MemberTaskRepository } from "@repo/core/modules/team/database/member-task/member-task.repository";
import {
  MEMBER_TASK_REPOSITORY,
  type MemberTaskRepositoryPort,
} from "@repo/core/modules/team/database/member-task/member-task.repository.port";
import {
  TEAM_DB,
  type TeamDb,
} from "@repo/core/modules/team/database/team.tables";
import { BoardViewDomainService } from "@repo/core/modules/team/domain/services/board-view/board-view.domain-service";
import { CardDomainService } from "@repo/core/modules/team/domain/services/card/card.domain-service";
import { DocumentKeepingDomainService } from "@repo/core/modules/team/domain/services/document-keeping/document-keeping.domain-service";
import { SyncWindowDomainService } from "@repo/core/modules/team/domain/services/sync-window/sync-window.domain-service";
import { GetBoardQueryHandler } from "@repo/core/modules/team/queries/get-board/get-board.query-handler";
import { GetMemberTaskQueryHandler } from "@repo/core/modules/team/queries/get-member-task/get-member-task.query-handler";
import { MemberDocumentPathQueryHandler } from "@repo/core/modules/team/queries/member-document-path/member-document-path.query-handler";
import { PickUpRepoQueryHandler } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.query-handler";
import { ReadMemberDocumentBytesQueryHandler } from "@repo/core/modules/team/queries/read-member-document-bytes/read-member-document-bytes.query-handler";
import { ReadMemberDocumentQueryHandler } from "@repo/core/modules/team/queries/read-member-document/read-member-document.query-handler";
import { BoardEventsService } from "@repo/core/modules/team/services/board-events/board-events.service";
import { BOARD_PULSE } from "@repo/core/modules/team/services/board/board-pulse.port";
import {
  BOARD,
  type BoardPort,
} from "@repo/core/modules/team/services/board/board.port";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { CatalogBoardService } from "@repo/core/modules/team/services/board/catalog-board.service";
import { StoredBoardService } from "@repo/core/modules/team/services/board/stored-board.service";
import { LockedCopiesEventsService } from "@repo/core/modules/team/services/locked-copies-events/locked-copies-events.service";
import { LockedCopiesContentService } from "@repo/core/modules/team/services/locked-copies/locked-copies-content.service";
import { LockedCopiesFilesService } from "@repo/core/modules/team/services/locked-copies/locked-copies-files.service";
import { LockedCopiesService } from "@repo/core/modules/team/services/locked-copies/locked-copies.service";
import { MemberDocumentChangesService } from "@repo/core/modules/team/services/member-document-changes/member-document-changes.service";
import { DueMemberDocumentsService } from "@repo/core/modules/team/services/member-document-copy/due-member-documents.service";
import { HeldMemberDocumentsService } from "@repo/core/modules/team/services/member-document-copy/held-member-documents.service";
import { MemberDocumentCopyFilesService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy-files.service";
import { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import { MemberDocumentReaderService } from "@repo/core/modules/team/services/member-document-reader/member-document-reader.service";
import { MemberDocumentRoomService } from "@repo/core/modules/team/services/member-document-room/member-document-room.service";
import { MemberDocumentRulesService } from "@repo/core/modules/team/services/member-document-rules/member-document-rules.service";
import { MemberDocumentLoadsService } from "@repo/core/modules/team/services/member-document-states/member-document-loads.service";
import { MemberDocumentStatesService } from "@repo/core/modules/team/services/member-document-states/member-document-states.service";
import { CatalogMemberDocumentSourceService } from "@repo/core/modules/team/services/member-document/catalog-member-document-source.service";
import {
  MEMBER_DOCUMENT_SOURCE,
  type MemberDocumentSourcePort,
} from "@repo/core/modules/team/services/member-document/member-document-source.port";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import { ServerMemberDocumentSourceService } from "@repo/core/modules/team/services/member-document/server-member-document-source.service";
import { MemberMirrorService } from "@repo/core/modules/team/services/member-mirror/member-mirror.service";
import { MemberRowsSizeService } from "@repo/core/modules/team/services/member-storage/member-rows-size.service";
import { MemberStorageService } from "@repo/core/modules/team/services/member-storage/member-storage.service";
import { MemberTaskWarmingService } from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";
import { MemberTaskService } from "@repo/core/modules/team/services/member-task/member-task.service";
import { PickedUpStateService } from "@repo/core/modules/team/services/picked-up-state/picked-up-state.service";
import { TeamService } from "@repo/core/modules/team/team.service";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

const MEMBER_DOCUMENT_COPIES_DIRECTORY = "shared-documents";

const LEGACY_MEMBER_DOCUMENTS_DIRECTORY = "member-documents";

@Module({
  imports: [
    CoreTaskModule,
    CoreTaskActivityModule,
    CoreDeviceStorageModule,
    CorePreferenceModule,
    CoreDocumentModule,
    CoreShareableDocumentModule,
    CoreCommentModule,
    CoreWorktreeModule,
    CoreRepoModule,
  ],
  providers: [
    CoreDatabaseModule.provideTables(TEAM_DB),
    CoreDeviceStorageModule.keepsTables("member-rows", [
      "member_task",
      "member_document",
      "member_task_outside",
      "member_document_copy",
      "member_document_released",
      "shared_task_name",
    ]),
    MemberStorageService,
    { provide: MEMBER_TASK_REPOSITORY, useClass: MemberTaskRepository },
    {
      provide: BOARD_CATALOG_PORT,
      useFactory: (
        config: CoreConfigService,
        clock: ClockService,
      ): InMemoryBoardCatalogAdapter | null => {
        const fakeTeamCount = config.getFakeTeamCount();
        return fakeTeamCount === null
          ? null
          : new InMemoryBoardCatalogAdapter(fakeTeamCount, clock);
      },
      inject: [CoreConfigService, ClockService],
    },
    {
      provide: BOARD,
      useFactory: (
        catalog: InMemoryBoardCatalogAdapter | null,
        db: TeamDb,
        memberTasks: MemberTaskRepositoryPort,
        server: ServerService,
        tasks: TaskService,
        documents: ShareableDocumentService,
        comments: CommentService,
        activities: TaskActivityService,
        states: MemberDocumentStatesService,
      ): BoardPort =>
        catalog === null
          ? new StoredBoardService(
              db,
              memberTasks,
              server,
              tasks,
              documents,
              comments,
              activities,
              new CardDomainService(),
              states,
            )
          : new CatalogBoardService(catalog),
      inject: [
        BOARD_CATALOG_PORT,
        TEAM_DB,
        MEMBER_TASK_REPOSITORY,
        ServerService,
        TaskService,
        ShareableDocumentService,
        CommentService,
        TaskActivityService,
        MemberDocumentStatesService,
      ],
    },
    {
      provide: BOARD_PULSE,
      useFactory: (catalog: InMemoryBoardCatalogAdapter | null) => catalog,
      inject: [BOARD_CATALOG_PORT],
    },
    {
      provide: MEMBER_DOCUMENT_COPIES,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): MemberDocumentCopiesPort => {
        if (config.getAdapterMode() === "fake") {
          return new InMemoryMemberDocumentCopiesAdapter();
        }
        return new NodeMemberDocumentCopiesAdapter({
          root: config.dataPath(MEMBER_DOCUMENT_COPIES_DIRECTORY),
          legacyFolder: config.dataPath(LEGACY_MEMBER_DOCUMENTS_DIRECTORY),
          logger: logging.child({ context: "team" }),
        });
      },
      inject: [CoreConfigService, LoggingService],
    },
    {
      provide: MEMBER_DOCUMENT_COPY_REPOSITORY,
      useClass: MemberDocumentCopyRepository,
    },
    {
      provide: MEMBER_DOCUMENT_SOURCE,
      useFactory: (
        catalog: InMemoryBoardCatalogAdapter | null,
        server: ServerService,
      ): MemberDocumentSourcePort =>
        catalog === null
          ? new ServerMemberDocumentSourceService(server)
          : new CatalogMemberDocumentSourceService(catalog),
      inject: [BOARD_CATALOG_PORT, ServerService],
    },
    SyncWindowDomainService,
    BoardViewDomainService,
    DocumentKeepingDomainService,
    MemberDocumentRulesService,
    MemberDocumentLoadsService,
    MemberDocumentStatesService,
    MemberDocumentChangesService,
    MemberDocumentRoomService,
    MemberDocumentCopyFilesService,
    HeldMemberDocumentsService,
    MemberMirrorService,
    MemberTaskWarmingService,
    MemberRowsSizeService,
    MemberStorageService,
    BoardService,
    MemberDocumentService,
    MemberDocumentReaderService,
    DueMemberDocumentsService,
    MemberDocumentCopyService,
    MemberTaskService,
    BoardEventsService,
    TeamService,
    GetBoardQueryHandler,
    GetMemberTaskQueryHandler,
    ReadMemberDocumentQueryHandler,
    ReadMemberDocumentBytesQueryHandler,
    MemberDocumentPathQueryHandler,
    PickUpRepoQueryHandler,
    LockedCopiesFilesService,
    LockedCopiesContentService,
    LockedCopiesService,
    PickedUpStateService,
    LockedCopiesEventsService,
    PickUpMemberTaskCommandHandler,
    PutDownMemberTaskCommandHandler,
    WarmMemberTaskCommandHandler,
  ],
  exports: [TeamService],
})
export class CoreTeamModule {}
