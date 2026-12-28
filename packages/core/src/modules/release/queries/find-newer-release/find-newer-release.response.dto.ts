import type { BreakingChanges } from "@repo/core/modules/release/domain/breaking-changes/breaking-changes.types";

export interface FindNewerReleaseResponseDto {
  version: string;
  url: string;
  breaking: BreakingChanges;
}
