import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreFileWatcherModule } from "@repo/core/modules/file-watcher/file-watcher.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  IGNORED_FILES_DISK_PORT,
  type IgnoredFilesDiskPort,
} from "@repo/core/modules/worktree/adapters/ignored-files-disk/ignored-files-disk.port";
import { InMemoryIgnoredFilesDiskAdapter } from "@repo/core/modules/worktree/adapters/ignored-files-disk/in-memory-ignored-files-disk.adapter";
import { NodeIgnoredFilesDiskAdapter } from "@repo/core/modules/worktree/adapters/ignored-files-disk/node-ignored-files-disk.adapter";
import { InMemoryLockedCopiesDiskAdapter } from "@repo/core/modules/worktree/adapters/locked-copies-disk/in-memory-locked-copies-disk.adapter";
import {
  LOCKED_COPIES_DISK_PORT,
  type LockedCopiesDiskPort,
} from "@repo/core/modules/worktree/adapters/locked-copies-disk/locked-copies-disk.port";
import { NodeLockedCopiesDiskAdapter } from "@repo/core/modules/worktree/adapters/locked-copies-disk/node-locked-copies-disk.adapter";
import { InMemoryWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/in-memory-worktree-disk.adapter";
import { NodeWorktreeDiskAdapter } from "@repo/core/modules/worktree/adapters/worktree-disk/node-worktree-disk.adapter";
import {
  WORKTREE_DISK_PORT,
  type WorktreeDiskPort,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { FakeWorktreeFilesAdapter } from "@repo/core/modules/worktree/adapters/worktree-files/fake-worktree-files.adapter";
import { RipgrepWorktreeFilesAdapter } from "@repo/core/modules/worktree/adapters/worktree-files/ripgrep-worktree-files.adapter";
import {
  WORKTREE_FILES_PORT,
  type WorktreeFilesPort,
} from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";
import { LaneWorktreeRepository } from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository";
import { LANE_WORKTREE_REPOSITORY } from "@repo/core/modules/worktree/database/lane-worktree/lane-worktree.repository.port";
import { WORKTREE_DB } from "@repo/core/modules/worktree/database/worktree.tables";
import { WorktreeRepository } from "@repo/core/modules/worktree/database/worktree/worktree.repository";
import { WORKTREE_REPOSITORY } from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { BranchNameDomainService } from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import { IgnoredSearchDomainService } from "@repo/core/modules/worktree/domain/services/ignored-search/ignored-search.domain-service";
import { LaneFolderDomainService } from "@repo/core/modules/worktree/domain/services/lane-folder/lane-folder.domain-service";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import { BroughtFilesService } from "@repo/core/modules/worktree/services/brought-files/brought-files.service";
import { LaneArchiveService } from "@repo/core/modules/worktree/services/lane-archive/lane-archive.service";
import { LaneRemovalService } from "@repo/core/modules/worktree/services/lane-removal/lane-removal.service";
import { LaneWorktreeService } from "@repo/core/modules/worktree/services/lane-worktree/lane-worktree.service";
import { LockedCopiesPathService } from "@repo/core/modules/worktree/services/locked-copies-path/locked-copies-path.service";
import { WorktreeCreationService } from "@repo/core/modules/worktree/services/worktree-creation/worktree-creation.service";
import { WorktreeDocumentsService } from "@repo/core/modules/worktree/services/worktree-documents/worktree-documents.service";
import { WorktreeFileService } from "@repo/core/modules/worktree/services/worktree-file/worktree-file.service";
import { WorktreeHeadService } from "@repo/core/modules/worktree/services/worktree-head/worktree-head.service";
import { WorktreeIgnoredService } from "@repo/core/modules/worktree/services/worktree-ignored/worktree-ignored.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";
import { WorktreeLockedCopiesService } from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
import { WorktreeMakingService } from "@repo/core/modules/worktree/services/worktree-making/worktree-making.service";
import { WorktreePlaceService } from "@repo/core/modules/worktree/services/worktree-place/worktree-place.service";
import { WorktreeRecreationService } from "@repo/core/modules/worktree/services/worktree-recreation/worktree-recreation.service";
import { WorktreeRemovalService } from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
import { WorktreeStorageService } from "@repo/core/modules/worktree/services/worktree-storage/worktree-storage.service";
import { WorktreeUncommittedService } from "@repo/core/modules/worktree/services/worktree-uncommitted/worktree-uncommitted.service";
import { WorktreeViewService } from "@repo/core/modules/worktree/services/worktree-view/worktree-view.service";
import { WorktreeWaitService } from "@repo/core/modules/worktree/services/worktree-wait/worktree-wait.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Module({
  imports: [CoreDeviceStorageModule, CoreFileWatcherModule, CoreGitModule],
  providers: [
    CoreDatabaseModule.provideTables(WORKTREE_DB),
    { provide: WORKTREE_REPOSITORY, useClass: WorktreeRepository },
    { provide: LANE_WORKTREE_REPOSITORY, useClass: LaneWorktreeRepository },
    {
      provide: WORKTREE_DISK_PORT,
      useFactory: (config: CoreConfigService): WorktreeDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryWorktreeDiskAdapter()
          : new NodeWorktreeDiskAdapter({
              keptDocuments: config.dataPath("archived-documents"),
            }),
      inject: [CoreConfigService],
    },
    {
      provide: WORKTREE_FILES_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        shell: ShellEnvironmentService,
        logging: LoggingService,
      ): WorktreeFilesPort =>
        config.getAdapterMode() === "fake"
          ? new FakeWorktreeFilesAdapter()
          : new RipgrepWorktreeFilesAdapter({
              processes,
              shell,
              logger: logging.child({ context: "worktree" }),
            }),
      inject: [
        CoreConfigService,
        ProcessService,
        ShellEnvironmentService,
        LoggingService,
      ],
    },
    {
      provide: IGNORED_FILES_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): IgnoredFilesDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryIgnoredFilesDiskAdapter()
          : new NodeIgnoredFilesDiskAdapter(
              logging.child({ context: "worktree" }),
            ),
      inject: [CoreConfigService, LoggingService],
    },
    BranchNameDomainService,
    LaneFolderDomainService,
    IgnoredSearchDomainService,
    WorktreePathDomainService,
    WorktreeRemovalDomainService,
    WorktreeFileService,
    WorktreeHeadService,
    WorktreeIgnoredService,
    WorktreeLineService,
    WorktreeCreationService,
    WorktreeMakingService,
    WorktreeRemovalService,
    WorktreeRecreationService,
    WorktreeDocumentsService,
    WorktreeUncommittedService,
    WorktreeStorageService,
    WorktreeService,
    {
      provide: LOCKED_COPIES_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        paths: LockedCopiesPathService,
      ): LockedCopiesDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryLockedCopiesDiskAdapter(paths)
          : new NodeLockedCopiesDiskAdapter(paths),
      inject: [CoreConfigService, LockedCopiesPathService],
    },
    LockedCopiesPathService,
    WorktreeLockedCopiesService,
    WorktreeViewService,
    WorktreeWaitService,
    WorktreePlaceService,
    LaneRemovalService,
    LaneArchiveService,
    LaneWorktreeService,
    BroughtFilesService,
  ],
  exports: [WorktreeService],
})
export class CoreWorktreeModule {}
