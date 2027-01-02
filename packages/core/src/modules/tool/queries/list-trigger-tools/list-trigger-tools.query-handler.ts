import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListTriggerToolsQuery } from "@repo/core/modules/tool/queries/list-trigger-tools/list-trigger-tools.query";
import {
  ToolService,
  type TriggerTool,
} from "@repo/core/modules/tool/tool.service";

@QueryHandler(ListTriggerToolsQuery)
@Injectable()
export class ListTriggerToolsQueryHandler implements IQueryHandler<ListTriggerToolsQuery> {
  public constructor(private readonly tools: ToolService) {}

  public execute(): Promise<TriggerTool[]> {
    return this.tools.triggerTools();
  }
}
