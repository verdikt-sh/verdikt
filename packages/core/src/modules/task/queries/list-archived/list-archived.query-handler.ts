import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListArchivedQuery } from "@repo/core/modules/task/queries/list-archived/list-archived.query";
import type { ListArchivedResponseDto } from "@repo/core/modules/task/queries/list-archived/list-archived.response.dto";
import {
  TASK_LIST,
  type TaskListPort,
} from "@repo/core/modules/task/services/task-list/task-list.port";

@QueryHandler(ListArchivedQuery)
@Injectable()
export class ListArchivedQueryHandler implements IQueryHandler<ListArchivedQuery> {
  public constructor(@Inject(TASK_LIST) private readonly tasks: TaskListPort) {}

  public execute({
    props,
  }: ListArchivedQuery): Promise<ListArchivedResponseDto> {
    return this.tasks.archived(props.orgId);
  }
}
