import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetToolCallSpaceQuery } from "@repo/core/modules/tool/queries/get-tool-call-space/get-tool-call-space.query";
import type { GetToolCallSpaceResponseDto } from "@repo/core/modules/tool/queries/get-tool-call-space/get-tool-call-space.response.dto";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@QueryHandler(GetToolCallSpaceQuery)
@Injectable()
export class GetToolCallSpaceQueryHandler implements IQueryHandler<GetToolCallSpaceQuery> {
  public constructor(private readonly tools: ToolService) {}

  public async execute({
    props,
  }: GetToolCallSpaceQuery): Promise<GetToolCallSpaceResponseDto> {
    return { orgId: await this.tools.spaceOfCall(props.callId) };
  }
}
