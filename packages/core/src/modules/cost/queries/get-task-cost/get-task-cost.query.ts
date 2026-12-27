import { Query } from "@nestjs/cqrs";
import type { GetTaskCostResponseDto } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.response.dto";

export interface GetTaskCostProps {
  taskId: string;
}

export class GetTaskCostQuery extends Query<GetTaskCostResponseDto> {
  public constructor(public readonly props: GetTaskCostProps) {
    super();
  }
}
