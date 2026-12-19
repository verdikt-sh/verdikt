import { Query } from "@nestjs/cqrs";
import type { ListTaskRunsResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";

export interface ListTaskRunsProps {
  taskIds: readonly string[];
}

export class ListTaskRunsQuery extends Query<ListTaskRunsResponseDto> {
  public constructor(public readonly props: ListTaskRunsProps) {
    super();
  }
}
