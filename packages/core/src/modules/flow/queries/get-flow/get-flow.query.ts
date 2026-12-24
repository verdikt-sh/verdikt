import { Query } from "@nestjs/cqrs";
import type { FlowLaunchFrom } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";

export interface GetFlowProps {
  id: string;
  from: FlowLaunchFrom;
}

export class GetFlowQuery extends Query<FlowDetailResponseDto | null> {
  public constructor(public readonly props: GetFlowProps) {
    super();
  }
}
