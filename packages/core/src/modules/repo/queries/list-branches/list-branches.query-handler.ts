import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListBranchesQuery } from "@repo/core/modules/repo/queries/list-branches/list-branches.query";
import type { ListBranchesResponseDto } from "@repo/core/modules/repo/queries/list-branches/list-branches.response.dto";
import { RepoService } from "@repo/core/modules/repo/repo.service";

@QueryHandler(ListBranchesQuery)
@Injectable()
export class ListBranchesQueryHandler implements IQueryHandler<ListBranchesQuery> {
  public constructor(private readonly repos: RepoService) {}

  public async execute({
    props,
  }: ListBranchesQuery): Promise<ListBranchesResponseDto> {
    const repo = await this.repos.get(props.repoId);
    return { branches: await this.repos.branches(repo) };
  }
}
