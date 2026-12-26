import type { StartBranch } from "@repo/core/modules/repo/domain/repo/start-branch.types";

export interface AddRepoResponseDto {
  id: string;
  name: string;
  firstName: string;
  root: string;
  startBranch: StartBranch | null;
}
