import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListTasksQuery } from "@repo/core/modules/task/queries/list-tasks/list-tasks.query";
import type { ListTasksResponseDto } from "@repo/core/modules/task/queries/list-tasks/list-tasks.response.dto";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";

@QueryHandler(ListTasksQuery)
@Injectable()
export class ListTasksQueryHandler implements IQueryHandler<ListTasksQuery> {
  public constructor(@Inject(TASK_LIST) private readonly tasks: TaskListPort) {}

  public execute(_query: ListTasksQuery): Promise<ListTasksResponseDto> {
    return this.tasks.list();
  }
}
