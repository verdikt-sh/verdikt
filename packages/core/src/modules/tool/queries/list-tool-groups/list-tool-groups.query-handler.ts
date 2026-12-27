import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListToolGroupsQuery } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.query";
import type { ListToolGroupsResponseDto } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(ListToolGroupsQuery)
@Injectable()
export class ListToolGroupsQueryHandler implements IQueryHandler<ListToolGroupsQuery> {
  public constructor(private readonly tools: ToolService) {}

  public execute(): Promise<ListToolGroupsResponseDto> {
    return this.tools.groups();
  }
}
