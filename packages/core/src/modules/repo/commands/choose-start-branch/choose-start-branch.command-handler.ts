import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ChooseStartBranchCommand } from "@repo/core/modules/repo/commands/choose-start-branch/choose-start-branch.command";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoStartBranchChosenEvent } from "@repo/core/modules/repo/domain/repo/repo-start-branch-chosen.event";
import {
  BranchGoneException,
  RepoGoneException,
} from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoService } from "@repo/core/modules/repo/repo.service";

@CommandHandler(ChooseStartBranchCommand)
@Injectable()
export class ChooseStartBranchCommandHandler implements ICommandHandler<ChooseStartBranchCommand> {
  public constructor(
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly service: RepoService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public async execute({ props }: ChooseStartBranchCommand): Promise<void> {
    const repo = await this.repos.getById(props.repoId);
    if (repo === null) {
      throw new RepoGoneException("no repo to start from has this id", {
        metadata: { id: props.repoId },
      });
    }
    const branch = (await this.service.branches(repo)).find(
      ({ ref }) => ref === props.ref,
    );
    if (branch === undefined) {
      throw new BranchGoneException("the branch chosen is gone", {
        metadata: { ref: props.ref },
      });
    }
    if (
      repo.startFrom(branch.isDefault ? null : branch.ref, this.clock.now())
    ) {
      await this.repos.save(repo);
      this.events.publish(new RepoStartBranchChosenEvent(repo.id));
    }
  }
}
