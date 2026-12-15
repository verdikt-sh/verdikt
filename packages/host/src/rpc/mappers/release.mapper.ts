import { CheckReleasesNowQuery } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.query";
import type { CheckReleasesNowResponseDto } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.response.dto";
import { FindNewerReleaseQuery } from "@repo/core/modules/release/queries/find-newer-release/find-newer-release.query";
import type { FindNewerReleaseResponseDto } from "@repo/core/modules/release/queries/find-newer-release/find-newer-release.response.dto";
import type { NewerRelease, ReleaseCheck } from "@repo/sdk";

export function toFindNewerReleaseQuery(): FindNewerReleaseQuery {
  return new FindNewerReleaseQuery();
}

export function toNewerRelease(
  found: FindNewerReleaseResponseDto | null,
): NewerRelease {
  if (found === null) return null;
  return {
    version: found.version,
    url: found.url,
  };
}

export function toCheckReleasesNowQuery(): CheckReleasesNowQuery {
  return new CheckReleasesNowQuery();
}

export function toReleaseCheck(
  found: CheckReleasesNowResponseDto,
): ReleaseCheck {
  return { status: found.status, release: toNewerRelease(found.release) };
}
