import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoDisconnectedEvent } from "@repo/core/modules/repo/domain/repo/repo-disconnected.event";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";

@CommandHandler(DisconnectRepoCommand)
@Injectable()
export class DisconnectRepoCommandHandler implements ICommandHandler<DisconnectRepoCommand> {
  public constructor(
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly clock: ClockService,
    private readonly events: EventBus,
  ) {}

  public async execute({ props }: DisconnectRepoCommand): Promise<void> {
    const repo = await this.repos.getById(props.repoId);
    if (repo === null) {
      throw new RepoGoneException("no repo to disconnect has this id", {
        metadata: { id: props.repoId },
      });
    }
    if (repo.disconnect(this.clock.now())) {
      await this.repos.save(repo);
      this.events.publish(new RepoDisconnectedEvent(repo.id));
    }
  }
}
