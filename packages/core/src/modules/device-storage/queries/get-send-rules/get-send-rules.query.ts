import { Query } from "@nestjs/cqrs";
import type { GetSendRulesResponseDto } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.response.dto";

export interface GetSendRulesProps {
  orgId: string;
}

export class GetSendRulesQuery extends Query<GetSendRulesResponseDto> {
  public constructor(public readonly props: GetSendRulesProps) {
    super();
  }
}
