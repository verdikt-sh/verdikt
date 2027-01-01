import { Query } from "@nestjs/cqrs";
import type { GetStorageOverviewResponseDto } from "@repo/core/modules/device-storage/queries/get-storage-overview/get-storage-overview.response.dto";

export class GetStorageOverviewQuery extends Query<GetStorageOverviewResponseDto> {}
