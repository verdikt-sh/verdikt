import type { StartingRef } from "@repo/core/modules/repo/repo.service";

export interface AddRepoResponseDto {
  id: string;
  name: string;
  firstName: string;
  startingRef: StartingRef | null;
}
