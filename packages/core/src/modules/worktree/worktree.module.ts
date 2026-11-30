import { dirname, join } from "node:path";

import { Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeFileWatcherAdapter } from "@repo/core/modules/worktree/adapters/file-watcher/fake-file-watcher.adapter";
import {
  FILE_WATCHER_PORT,
  type FileWatcherPort,
} from "@repo/core/modules/worktree/adapters/file-watcher/file-watcher.port";
import { ParcelFileWatcherAdapter } from "@repo/core/modules/worktree/adapters/file-watcher/parcel-file-watcher.adapter";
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
import { WORKTREE_DB } from "@repo/core/modules/worktree/database/worktree.tables";
import { WorktreeRepository } from "@repo/core/modules/worktree/database/worktree/worktree.repository";
import { WORKTREE_REPOSITORY } from "@repo/core/modules/worktree/database/worktree/worktree.repository.port";
import { BranchNameDomainService } from "@repo/core/modules/worktree/domain/services/branch-name/branch-name.domain-service";
import { LockedCopiesPathDomainService } from "@repo/core/modules/worktree/domain/services/locked-copies-path/locked-copies-path.domain-service";
import { WorktreePathDomainService } from "@repo/core/modules/worktree/domain/services/worktree-path/worktree-path.domain-service";
import { WorktreeRemovalDomainService } from "@repo/core/modules/worktree/domain/services/worktree-removal/worktree-removal.domain-service";
import { WorktreeCreationService } from "@repo/core/modules/worktree/services/worktree-creation/worktree-creation.service";
import { WorktreeDocumentsService } from "@repo/core/modules/worktree/services/worktree-documents/worktree-documents.service";
import { WorktreeFileService } from "@repo/core/modules/worktree/services/worktree-file/worktree-file.service";
import { WorktreeLineService } from "@repo/core/modules/worktree/services/worktree-line/worktree-line.service";
import { WorktreeLockedCopiesService } from "@repo/core/modules/worktree/services/worktree-locked-copies/worktree-locked-copies.service";
import { WorktreeRecreationService } from "@repo/core/modules/worktree/services/worktree-recreation/worktree-recreation.service";
import { WorktreeRemovalService } from "@repo/core/modules/worktree/services/worktree-removal/worktree-removal.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Module({
  imports: [CoreGitModule],
  providers: [
    CoreDatabaseModule.provideTables(WORKTREE_DB),
    { provide: WORKTREE_REPOSITORY, useClass: WorktreeRepository },
    {
      provide: WORKTREE_DISK_PORT,
      useFactory: (config: CoreConfigService): WorktreeDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryWorktreeDiskAdapter()
          : new NodeWorktreeDiskAdapter({
              keptDocuments: join(
                dirname(config.getSqlitePath()),
                "archived-documents",
              ),
            }),
      inject: [CoreConfigService],
    },
    {
      provide: FILE_WATCHER_PORT,
      useFactory: (
        config: CoreConfigService,
        logging: LoggingService,
      ): FileWatcherPort =>
        config.getAdapterMode() === "fake"
          ? new FakeFileWatcherAdapter()
          : new ParcelFileWatcherAdapter(
              logging.child({ context: "worktree" }),
            ),
      inject: [CoreConfigService, LoggingService],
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
    BranchNameDomainService,
    WorktreePathDomainService,
    WorktreeRemovalDomainService,
    WorktreeFileService,
    WorktreeLineService,
    WorktreeCreationService,
    WorktreeRemovalService,
    WorktreeRecreationService,
    WorktreeDocumentsService,
    WorktreeService,
    {
      provide: LOCKED_COPIES_DISK_PORT,
      useFactory: (
        config: CoreConfigService,
        paths: LockedCopiesPathDomainService,
      ): LockedCopiesDiskPort =>
        config.getAdapterMode() === "fake"
          ? new InMemoryLockedCopiesDiskAdapter(paths)
          : new NodeLockedCopiesDiskAdapter(paths),
      inject: [CoreConfigService, LockedCopiesPathDomainService],
    },
    LockedCopiesPathDomainService,
    WorktreeLockedCopiesService,
  ],
  exports: [WorktreeService],
})
export class CoreWorktreeModule {}
