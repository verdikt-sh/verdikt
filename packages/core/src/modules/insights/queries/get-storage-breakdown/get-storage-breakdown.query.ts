import { Query } from "@nestjs/cqrs";
import type { GetStorageBreakdownResponseDto } from "@repo/core/modules/insights/queries/get-storage-breakdown/get-storage-breakdown.response.dto";

export interface GetStorageBreakdownProps {
  orgId: string;
}

export class GetStorageBreakdownQuery extends Query<GetStorageBreakdownResponseDto> {
  public constructor(public readonly props: GetStorageBreakdownProps) {
    super();
  }
}
