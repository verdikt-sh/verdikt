import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { PickUpRepoQuery } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.query";
import type { PickUpRepoResponseDto } from "@repo/core/modules/team/queries/pick-up-repo/pick-up-repo.response.dto";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";

@QueryHandler(PickUpRepoQuery)
@Injectable()
export class PickUpRepoQueryHandler implements IQueryHandler<PickUpRepoQuery> {
  public constructor(
    private readonly board: BoardService,
    private readonly repos: RepoService,
  ) {}

  public async execute({
    props,
  }: PickUpRepoQuery): Promise<PickUpRepoResponseDto> {
    const detail = await this.board.task(props.taskId);
    if (detail === null) {
      return { repo: null };
    }
    const repo = await this.repos.matching({
      remote: detail.task.repoRemote,
      name: detail.task.repoName,
    });
    return { repo: repo === null ? null : { id: repo.id, name: repo.name } };
  }
}
