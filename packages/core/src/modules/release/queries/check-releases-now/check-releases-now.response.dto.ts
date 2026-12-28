import type { FindNewerReleaseResponseDto } from "@repo/core/modules/release/queries/find-newer-release/find-newer-release.response.dto";

export interface CheckReleasesNowResponseDto {
  status: "newer" | "current" | "unread" | "unchecked";
  release: FindNewerReleaseResponseDto | null;
}
