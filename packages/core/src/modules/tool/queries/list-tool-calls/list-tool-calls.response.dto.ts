import type { ToolCallResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";

export interface ListToolCallsResponseDto {
  calls: ToolCallResponseDto[];
}

export interface ToolCallInSpaceResponseDto extends ToolCallResponseDto {
  orgId: string | null;
}

export interface ListToolCallsInSpacesResponseDto {
  calls: ToolCallInSpaceResponseDto[];
}
