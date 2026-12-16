import type { StartingRef } from "@repo/core/modules/repo/repo.service";

export interface ListReposRepoDto {
  id: string;
  name: string;
  firstName: string;
  startingRef: StartingRef | null;
}

export interface ListReposResponseDto {
  repos: ListReposRepoDto[];
}
