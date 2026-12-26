import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { startBranchOf } from "@repo/core/modules/repo/domain/repo/start-branch.types";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import type { ListReposResponseDto } from "@repo/core/modules/repo/queries/list-repos/list-repos.response.dto";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@QueryHandler(ListReposQuery)
@Injectable()
export class ListReposQueryHandler implements IQueryHandler<ListReposQuery> {
  public constructor(
    private readonly repos: RepoService,
    private readonly worktrees: WorktreeService,
  ) {}

  public async execute(_query: ListReposQuery): Promise<ListReposResponseDto> {
    const repos = await this.repos.connected();
    const firstNames = await Promise.all(
      repos.map((repo) => this.worktrees.firstName(repo.root)),
    );
    return {
      repos: repos.map((repo, index) => ({
        id: repo.id,
        name: repo.name,
        firstName: firstNames[index] ?? "",
        root: repo.root,
        startBranch: startBranchOf(repo.startRef),
      })),
    };
  }
}
