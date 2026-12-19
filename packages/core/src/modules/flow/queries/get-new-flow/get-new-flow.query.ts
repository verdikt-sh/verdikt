import { Query } from "@nestjs/cqrs";
import type { NewFlowResponseDto } from "@repo/core/modules/flow/queries/get-new-flow/get-new-flow.response.dto";

export interface GetNewFlowProps {
  id: string;
}

export class GetNewFlowQuery extends Query<NewFlowResponseDto | null> {
  public constructor(public readonly props: GetNewFlowProps) {
    super();
  }
}
