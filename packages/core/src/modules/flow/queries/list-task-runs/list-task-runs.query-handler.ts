import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ListTaskRunsQuery } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.query";
import type { ListTaskRunsResponseDto } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.response.dto";

@QueryHandler(ListTaskRunsQuery)
@Injectable()
export class ListTaskRunsQueryHandler implements IQueryHandler<ListTaskRunsQuery> {
  public constructor(private readonly flows: FlowService) {}

  public async execute(
    query: ListTaskRunsQuery,
  ): Promise<ListTaskRunsResponseDto> {
    return { runs: await this.flows.taskRuns(query.props.taskIds) };
  }
}
