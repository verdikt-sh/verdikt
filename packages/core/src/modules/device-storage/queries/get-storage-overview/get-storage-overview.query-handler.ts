import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { GetStorageOverviewQuery } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.query";
import type { GetStorageOverviewResponseDto } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.response.dto";
import { StorageLimitService } from "@repo/core/modules/device-storage/services/storage-limit/storage-limit.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";

@QueryHandler(GetStorageOverviewQuery)
@Injectable()
export class GetStorageOverviewQueryHandler implements IQueryHandler<GetStorageOverviewQuery> {
  public constructor(
    private readonly overviews: StorageOverviewService,
    private readonly limit: StorageLimitService,
  ) {}

  public async execute(): Promise<GetStorageOverviewResponseDto> {
    const overview = await this.overviews.overview();
    const isLimitStuck = await this.limit.isStuck();
    const isLimitReached = !(await this.limit.keepsMore());
    return { ...overview, isLimitStuck, isLimitReached };
  }
}
