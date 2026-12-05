import { Query } from "@nestjs/cqrs";
import type { FlowRunResponseDto } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.response.dto";

export interface GetFlowRunProps {
  sessionId: string;
}

export class GetFlowRunQuery extends Query<FlowRunResponseDto | null> {
  public constructor(public readonly props: GetFlowRunProps) {
    super();
  }
}
