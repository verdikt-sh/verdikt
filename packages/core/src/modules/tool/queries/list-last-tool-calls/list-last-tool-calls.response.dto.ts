import type { ToolCallResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";

export interface LastToolCallResponseDto {
  repoId: string | null;
  orgId: string | null;
  call: ToolCallResponseDto;
}

export interface ListLastToolCallsResponseDto {
  calls: LastToolCallResponseDto[];
}
