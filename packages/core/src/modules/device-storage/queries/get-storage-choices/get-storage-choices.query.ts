import { Query } from "@nestjs/cqrs";
import type { GetStorageChoicesResponseDto } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.response.dto";

export class GetStorageChoicesQuery extends Query<GetStorageChoicesResponseDto> {}
