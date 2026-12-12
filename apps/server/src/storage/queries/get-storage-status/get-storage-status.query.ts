import { Query } from "@nestjs/cqrs";

import type { GetStorageStatusResponseDto } from "~/storage/queries/get-storage-status/get-storage-status.response.dto";

export interface GetStorageStatusProps {
  detailed: boolean;
}

export class GetStorageStatusQuery extends Query<GetStorageStatusResponseDto> {
  public constructor(public readonly props: GetStorageStatusProps) {
    super();
  }
}
