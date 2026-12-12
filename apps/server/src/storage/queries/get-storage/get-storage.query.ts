import { Query } from "@nestjs/cqrs";
import type { InsightsPeriod } from "@repo/server-contract/insights.contract";

import type { GetStorageResponseDto } from "~/storage/queries/get-storage/get-storage.response.dto";

export interface GetStorageProps {
  period: InsightsPeriod;
}

export class GetStorageQuery extends Query<GetStorageResponseDto> {
  public constructor(public readonly props: GetStorageProps) {
    super();
  }
}
