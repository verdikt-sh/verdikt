import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { TOOL_GUIDE } from "@repo/core/modules/tool/domain/tool/tool-guide.catalog";
import { GetToolGuideQuery } from "@repo/core/modules/tool/queries/get-tool-guide/get-tool-guide.query";
import type { GetToolGuideResponseDto } from "@repo/core/modules/tool/queries/get-tool-guide/get-tool-guide.response.dto";

@QueryHandler(GetToolGuideQuery)
@Injectable()
export class GetToolGuideQueryHandler implements IQueryHandler<GetToolGuideQuery> {
  public execute(): Promise<GetToolGuideResponseDto> {
    return Promise.resolve({ text: TOOL_GUIDE });
  }
}
