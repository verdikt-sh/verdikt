import type { OpenFlowResponseDto } from "@repo/core/modules/flow/commands/open-flow/open-flow.response.dto";

export interface CreateFlowFileResponseDto {
  id: string;
  opened: OpenFlowResponseDto;
}
