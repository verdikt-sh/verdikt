import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { AutomationService } from "@repo/core/modules/automation/automation.service";
import { ListRunsOfTasksQuery } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.query";
import type { RunOfTaskResponseDto } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.response.dto";

@QueryHandler(ListRunsOfTasksQuery)
@Injectable()
export class ListRunsOfTasksQueryHandler implements IQueryHandler<ListRunsOfTasksQuery> {
  public constructor(private readonly automations: AutomationService) {}

  public execute(query: ListRunsOfTasksQuery): Promise<RunOfTaskResponseDto[]> {
    return this.automations.runsOfTasks(query.props.taskIds);
  }
}
