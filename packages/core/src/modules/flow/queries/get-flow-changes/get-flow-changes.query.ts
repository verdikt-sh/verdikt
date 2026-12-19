import { Query } from "@nestjs/cqrs";
import type { FlowChangesResponseDto } from "@repo/core/modules/flow/queries/get-flow-changes/get-flow-changes.response.dto";

export interface GetFlowChangesProps {
  id: string;
}

export class GetFlowChangesQuery extends Query<FlowChangesResponseDto | null> {
  public constructor(public readonly props: GetFlowChangesProps) {
    super();
  }
}
