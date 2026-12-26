import { type DynamicModule, Global, Module } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import {
  DelegatedFolderPickerAdapter,
  type PickFolder,
} from "@repo/core/modules/repo/adapters/folder-picker/delegated-folder-picker.adapter";
import { FakeFolderPickerAdapter } from "@repo/core/modules/repo/adapters/folder-picker/fake-folder-picker.adapter";
import {
  FOLDER_PICKER_PORT,
  type FolderPickerPort,
} from "@repo/core/modules/repo/adapters/folder-picker/folder-picker.port";
import { AddRepoCommandHandler } from "@repo/core/modules/repo/commands/add-repo/add-repo.command-handler";
import { ChooseStartBranchCommandHandler } from "@repo/core/modules/repo/commands/choose-start-branch/choose-start-branch.command-handler";
import { DisconnectRepoCommandHandler } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command-handler";
import { OpenAgentFileCommandHandler } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.command-handler";
import { REPO_DB } from "@repo/core/modules/repo/database/repo.tables";
import { RepoRepository } from "@repo/core/modules/repo/database/repo/repo.repository";
import { REPO_REPOSITORY } from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoRemoteDomainService } from "@repo/core/modules/repo/domain/services/repo-remote/repo-remote.domain-service";
import { ListAgentFilesQueryHandler } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.query-handler";
import { ListBranchesQueryHandler } from "@repo/core/modules/repo/queries/list-branches/list-branches.query-handler";
import { ListReposQueryHandler } from "@repo/core/modules/repo/queries/list-repos/list-repos.query-handler";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

export interface RepoModuleOptions {
  pickFolder: PickFolder;
}

@Global()
@Module({})
export class CoreRepoModule {
  public static forRoot({ pickFolder }: RepoModuleOptions): DynamicModule {
    return {
      module: CoreRepoModule,
      imports: [CoreGitModule, CoreOpenInModule, CoreWorktreeModule],
      providers: [
        CoreDatabaseModule.provideTables(REPO_DB),
        { provide: REPO_REPOSITORY, useClass: RepoRepository },
        {
          provide: FOLDER_PICKER_PORT,
          useFactory: (config: CoreConfigService): FolderPickerPort =>
            config.getAdapterMode() === "fake"
              ? new FakeFolderPickerAdapter()
              : new DelegatedFolderPickerAdapter(pickFolder),
          inject: [CoreConfigService],
        },
        RepoRemoteDomainService,
        RepoService,
        AddRepoCommandHandler,
        ChooseStartBranchCommandHandler,
        DisconnectRepoCommandHandler,
        ListBranchesQueryHandler,
        ListReposQueryHandler,
        ListAgentFilesQueryHandler,
        OpenAgentFileCommandHandler,
      ],
      exports: [RepoService],
    };
  }
}
