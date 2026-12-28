import type { AgentCapability } from "@repo/core/modules/agent-provider/domain/agent/agent-capability.types";
import type { AgentPermissionModeOption } from "@repo/core/modules/agent-provider/domain/agent/agent.types";

export interface AgentResponseDto {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  command: string;
  installCommand: string;
  capabilities: AgentCapability[];
  permissionModes: AgentPermissionModeOption[];
  newLineKeys: string | null;
  skillSign: string | null;
  fastModeCost: string | null;
  modelPrefixes: string[];
  ownPreferences: boolean;
}

export interface ListAgentsResponseDto {
  agents: AgentResponseDto[];
}
