import type { RepoBranch } from "@repo/core/modules/repo/repo.service";

export interface ListBranchesResponseDto {
  branches: RepoBranch[];
}
