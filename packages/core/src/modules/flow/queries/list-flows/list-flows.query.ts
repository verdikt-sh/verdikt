import { Query } from "@nestjs/cqrs";
import type { ListFlowsResponseDto } from "@repo/core/modules/flow/queries/list-flows/list-flows.response.dto";
import type { StartRefAsk } from "@repo/core/modules/repo/repo.service";

export interface ListFlowsProps extends StartRefAsk {
  repoId: string;
}

export class ListFlowsQuery extends Query<ListFlowsResponseDto> {
  public constructor(public readonly props: ListFlowsProps) {
    super();
  }
}
