import type { ToolCallResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";

export interface ListToolCallsResponseDto {
  calls: ToolCallResponseDto[];
}
