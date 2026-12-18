import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import type { ListReposResponseDto } from "@repo/core/modules/repo/queries/list-repos/list-repos.response.dto";
import type { AddedRepo, RepoList } from "@repo/sdk";

export function toListReposQuery(): ListReposQuery {
  return new ListReposQuery();
}

export function toRepoList(list: ListReposResponseDto): RepoList {
  return {
    repos: list.repos.map((repo) => ({
      id: repo.id,
      name: repo.name,
      firstName: repo.firstName,
      startingRef: repo.startingRef,
    })),
  };
}

export function toAddRepoCommand(): AddRepoCommand {
  return new AddRepoCommand();
}

export function toAddedRepo(repo: AddRepoResponseDto | null): AddedRepo {
  if (repo === null) return null;
  return {
    id: repo.id,
    name: repo.name,
    firstName: repo.firstName,
    startingRef: repo.startingRef,
  };
}
