import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListToolCallsQuery } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.query";
import type { ListToolCallsInSpacesResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(ListToolCallsQuery)
@Injectable()
export class ListToolCallsQueryHandler implements IQueryHandler<ListToolCallsQuery> {
  public constructor(private readonly tools: ToolService) {}

  public execute({
    props,
  }: ListToolCallsQuery): Promise<ListToolCallsInSpacesResponseDto> {
    return this.tools.calls(props);
  }
}
