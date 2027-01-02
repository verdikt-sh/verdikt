import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { FetchAheadCommand } from "@repo/core/modules/repo/commands/fetch-ahead/fetch-ahead.command";
import { RepoService } from "@repo/core/modules/repo/repo.service";

@CommandHandler(FetchAheadCommand)
@Injectable()
export class FetchAheadCommandHandler implements ICommandHandler<FetchAheadCommand> {
  public constructor(private readonly repos: RepoService) {}

  public async execute({
    props: { repoId, startRef },
  }: FetchAheadCommand): Promise<void> {
    this.repos.fetchAhead(await this.repos.get(repoId), startRef);
  }
}
