import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetToolQuery } from "@repo/core/modules/tool/queries/get-tool/get-tool.query";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(GetToolQuery)
@Injectable()
export class GetToolQueryHandler implements IQueryHandler<GetToolQuery> {
  public constructor(private readonly tools: ToolService) {}

  public async execute({
    props,
  }: GetToolQuery): Promise<GetToolResponseDto | null> {
    return this.tools.get(props);
  }
}
