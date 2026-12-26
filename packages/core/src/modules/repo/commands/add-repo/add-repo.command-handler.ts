import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  FOLDER_PICKER_PORT,
  type FolderPickerPort,
} from "@repo/core/modules/repo/adapters/folder-picker/folder-picker.port";
import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
import { RepoNotARepositoryException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { startBranchOf } from "@repo/core/modules/repo/domain/repo/start-branch.types";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@CommandHandler(AddRepoCommand)
@Injectable()
export class AddRepoCommandHandler implements ICommandHandler<AddRepoCommand> {
  public constructor(
    @Inject(FOLDER_PICKER_PORT) private readonly picker: FolderPickerPort,
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public async execute(
    _command: AddRepoCommand,
  ): Promise<AddRepoResponseDto | null> {
    const folder = await this.picker.pick();
    if (folder === null) {
      return null;
    }
    const found = await this.git.findRepository(folder);
    if (found === null) {
      throw new RepoNotARepositoryException(
        "the folder picked is not inside a git repository",
      );
    }
    const known = await this.repos.findByRoot(found.root);
    const at = this.clock.now();
    const repo =
      known ?? RepoAggregate.add({ id: uuidV7(at), root: found.root, at });
    if (known === null || known.reconnect(at)) {
      await this.repos.save(repo);
      this.events.publish(new RepoAddedEvent(repo.id));
    }
    return {
      id: repo.id,
      name: repo.name,
      firstName: await this.worktrees.firstName(repo.root),
      root: repo.root,
      startBranch: startBranchOf(repo.startRef),
    };
  }
}
