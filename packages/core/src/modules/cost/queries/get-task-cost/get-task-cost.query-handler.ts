import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetTaskCostQuery } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.query";
import type { GetTaskCostResponseDto } from "@repo/core/modules/cost/queries/get-task-cost/get-task-cost.response.dto";
import { CostReadService } from "@repo/core/modules/cost/services/cost-read/cost-read.service";

@QueryHandler(GetTaskCostQuery)
@Injectable()
export class GetTaskCostQueryHandler implements IQueryHandler<GetTaskCostQuery> {
  public constructor(private readonly costs: CostReadService) {}

  public execute({ props }: GetTaskCostQuery): Promise<GetTaskCostResponseDto> {
    return this.costs.ofTask(props.taskId);
  }
}
