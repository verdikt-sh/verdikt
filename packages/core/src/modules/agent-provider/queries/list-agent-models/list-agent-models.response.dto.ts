import type { AgentEffort } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export interface AgentModelResponseDto {
  value: string;
  displayName: string;
  description: string | null;
  effortLevels: AgentEffort[];
  supportsFastMode: boolean;
  isDefault: boolean;
  disabled: boolean;
  version: string | null;
  older: boolean;
  resolvedModel: string | null;
}

export interface ListAgentModelsResponseDto {
  models: AgentModelResponseDto[];
  complete: boolean;
  hooksOff: boolean;
}
