import type { ToolCallResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";

export interface LastToolCallResponseDto {
  repoId: string | null;
  call: ToolCallResponseDto;
}

export interface ListLastToolCallsResponseDto {
  calls: LastToolCallResponseDto[];
}
