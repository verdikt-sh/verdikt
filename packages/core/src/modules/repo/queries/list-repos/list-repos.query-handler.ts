import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import type { ListReposResponseDto } from "@repo/core/modules/repo/queries/list-repos/list-repos.response.dto";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@QueryHandler(ListReposQuery)
@Injectable()
export class ListReposQueryHandler implements IQueryHandler<ListReposQuery> {
  public constructor(
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly worktrees: WorktreeService,
  ) {}

  public async execute(_query: ListReposQuery): Promise<ListReposResponseDto> {
    const repos = await this.repos.findAll();
    const firstNames = await Promise.all(
      repos.map((repo) => this.worktrees.firstName(repo.root)),
    );
    return {
      repos: repos.map((repo, index) => ({
        id: repo.id,
        name: repo.name,
        firstName: firstNames[index] ?? "",
        root: repo.root,
      })),
    };
  }
}
