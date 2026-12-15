import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { CheckReleasesNowQuery } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.query";
import type { CheckReleasesNowResponseDto } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.response.dto";
import { ReleaseService } from "@repo/core/modules/release/release.service";

@QueryHandler(CheckReleasesNowQuery)
@Injectable()
export class CheckReleasesNowQueryHandler implements IQueryHandler<CheckReleasesNowQuery> {
  public constructor(private readonly releases: ReleaseService) {}

  public execute(
    _query: CheckReleasesNowQuery,
  ): Promise<CheckReleasesNowResponseDto> {
    return this.releases.checkNow();
  }
}
