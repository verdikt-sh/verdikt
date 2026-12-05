import { Query } from "@nestjs/cqrs";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";

export interface GetFlowProps {
  id: string;
}

export class GetFlowQuery extends Query<FlowDetailResponseDto | null> {
  public constructor(public readonly props: GetFlowProps) {
    super();
  }
}
