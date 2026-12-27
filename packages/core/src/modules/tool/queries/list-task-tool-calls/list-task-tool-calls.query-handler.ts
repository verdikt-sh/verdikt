import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListTaskToolCallsQuery } from "@repo/core/modules/tool/queries/list-task-tool-calls/list-task-tool-calls.query";
import type { ListToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(ListTaskToolCallsQuery)
@Injectable()
export class ListTaskToolCallsQueryHandler implements IQueryHandler<ListTaskToolCallsQuery> {
  public constructor(private readonly tools: ToolService) {}

  public execute({
    props,
  }: ListTaskToolCallsQuery): Promise<ListToolCallsResponseDto> {
    return this.tools.taskCalls(props.taskId);
  }
}
