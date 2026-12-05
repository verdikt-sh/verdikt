import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListTaskPanelsQuery } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.query";
import type { ListTaskPanelsResponseDto } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.response.dto";
import { TaskPanelService } from "@repo/core/modules/task-panel/task-panel.service";

@QueryHandler(ListTaskPanelsQuery)
@Injectable()
export class ListTaskPanelsQueryHandler implements IQueryHandler<ListTaskPanelsQuery> {
  public constructor(private readonly panels: TaskPanelService) {}

  public execute(
    _query: ListTaskPanelsQuery,
  ): Promise<ListTaskPanelsResponseDto> {
    return this.panels.list();
  }
}
