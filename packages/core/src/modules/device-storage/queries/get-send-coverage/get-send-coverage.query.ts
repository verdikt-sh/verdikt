import { Query } from "@nestjs/cqrs";
import type { GetSendCoverageResponseDto } from "@repo/core/modules/device-storage/queries/get-send-coverage/get-send-coverage.response.dto";

export interface GetSendCoverageProps {
  orgId: string;
}

export class GetSendCoverageQuery extends Query<GetSendCoverageResponseDto> {
  public constructor(public readonly props: GetSendCoverageProps) {
    super();
  }
}
