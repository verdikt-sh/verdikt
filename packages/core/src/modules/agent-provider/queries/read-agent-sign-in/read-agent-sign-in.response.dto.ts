import type { AgentSignInState } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

export interface AgentSignInResponseDto {
  state: AgentSignInState;
  command: string | null;
}
