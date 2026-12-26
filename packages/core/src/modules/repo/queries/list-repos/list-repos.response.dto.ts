import type { StartBranch } from "@repo/core/modules/repo/domain/repo/start-branch.types";

export interface ListReposRepoDto {
  id: string;
  name: string;
  firstName: string;
  root: string;
  startBranch: StartBranch | null;
}

export interface ListReposResponseDto {
  repos: ListReposRepoDto[];
}
