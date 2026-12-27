import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListToolFilesQuery } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.query";
import type { ListToolFilesResponseDto } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(ListToolFilesQuery)
@Injectable()
export class ListToolFilesQueryHandler implements IQueryHandler<ListToolFilesQuery> {
  public constructor(private readonly tools: ToolService) {}

  public execute({
    props,
  }: ListToolFilesQuery): Promise<ListToolFilesResponseDto> {
    return this.tools.files(props.repoId);
  }
}
