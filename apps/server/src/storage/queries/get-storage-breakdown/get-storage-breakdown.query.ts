import { Query } from "@nestjs/cqrs";

import type { GetStorageBreakdownResponseDto } from "~/storage/queries/get-storage-breakdown/get-storage-breakdown.response.dto";

export class GetStorageBreakdownQuery extends Query<GetStorageBreakdownResponseDto> {}
