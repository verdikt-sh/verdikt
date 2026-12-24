import { Query } from "@nestjs/cqrs";
import type { FlowDeletionResponseDto } from "@repo/core/modules/flow/queries/get-flow-deletion/get-flow-deletion.response.dto";

export interface GetFlowDeletionProps {
  id: string;
}

export class GetFlowDeletionQuery extends Query<FlowDeletionResponseDto | null> {
  public constructor(public readonly props: GetFlowDeletionProps) {
    super();
  }
}
