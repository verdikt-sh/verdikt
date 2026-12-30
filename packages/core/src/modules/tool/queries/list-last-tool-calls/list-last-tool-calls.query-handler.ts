import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListLastToolCallsQuery } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.query";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(ListLastToolCallsQuery)
@Injectable()
export class ListLastToolCallsQueryHandler implements IQueryHandler<ListLastToolCallsQuery> {
  public constructor(private readonly tools: ToolService) {}

  public execute({
    props,
  }: ListLastToolCallsQuery): Promise<ListLastToolCallsResponseDto> {
    return this.tools.lastCalls(props);
  }
}
