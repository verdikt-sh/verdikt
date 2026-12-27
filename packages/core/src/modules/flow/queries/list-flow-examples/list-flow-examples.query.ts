import { Query } from "@nestjs/cqrs";
import type { ListFlowExamplesResponseDto } from "@repo/core/modules/flow/queries/list-flow-examples/list-flow-examples.response.dto";

export interface ListFlowExamplesProps {
  repoId: string;
}

export class ListFlowExamplesQuery extends Query<ListFlowExamplesResponseDto> {
  public constructor(public readonly props: ListFlowExamplesProps) {
    super();
  }
}
