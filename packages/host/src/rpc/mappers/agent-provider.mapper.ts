import { FindAgentQuery } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.query";
import type { FindAgentResponseDto } from "@repo/core/modules/agent-provider/queries/find-agent/find-agent.response.dto";
import { ListAgentModelsQuery } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.query";
import type {
  AgentModelResponseDto,
  ListAgentModelsResponseDto,
} from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.response.dto";
import { ListAgentsQuery } from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.query";
import type {
  AgentResponseDto,
  ListAgentsResponseDto,
} from "@repo/core/modules/agent-provider/queries/list-agents/list-agents.response.dto";
import { ReadAgentSignInQuery } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.query";
import type { AgentSignInResponseDto } from "@repo/core/modules/agent-provider/queries/read-agent-sign-in/read-agent-sign-in.response.dto";
import type {
  Agent,
  AgentList,
  AgentModel,
  AgentModels,
  AgentModelsInput,
  AgentSignIn,
  FindAgentInput,
  FoundAgent,
} from "@repo/sdk";

export function toListAgentsQuery(): ListAgentsQuery {
  return new ListAgentsQuery();
}

function toAgent(agent: AgentResponseDto): Agent {
  return {
    id: agent.id,
    label: agent.label,
    shortLabel: agent.shortLabel,
    icon: agent.icon,
    command: agent.command,
    installCommand: agent.installCommand,
    capabilities: agent.capabilities,
    permissionModes: agent.permissionModes.map(
      ({ mode, label, description }) => ({ mode, label, description }),
    ),
    newLineKeys: agent.newLineKeys,
    skillSign: agent.skillSign,
    fastModeCost: agent.fastModeCost,
    modelPrefixes: agent.modelPrefixes,
    ownPreferences: agent.ownPreferences,
  };
}

export function toAgentList(listed: ListAgentsResponseDto): AgentList {
  return { agents: listed.agents.map(toAgent) };
}

export function toFindAgentQuery(input: FindAgentInput): FindAgentQuery {
  return new FindAgentQuery({ agent: input.agent });
}

export function toFoundAgent({
  installation,
}: FindAgentResponseDto): FoundAgent {
  return {
    installation:
      installation === null
        ? null
        : { path: installation.path, version: installation.version },
  };
}

export function toReadAgentSignInQuery(
  input: FindAgentInput,
): ReadAgentSignInQuery {
  return new ReadAgentSignInQuery({ agent: input.agent });
}

export function toAgentSignIn({
  state,
  command,
}: AgentSignInResponseDto): AgentSignIn {
  return { state, command };
}

export function toListAgentModelsQuery(
  input: AgentModelsInput,
): ListAgentModelsQuery {
  return new ListAgentModelsQuery({ agent: input.agent, fresh: input.fresh });
}

function toAgentModel(model: AgentModelResponseDto): AgentModel {
  return {
    value: model.value,
    displayName: model.displayName,
    description: model.description,
    effortLevels: model.effortLevels,
    supportsFastMode: model.supportsFastMode,
    isDefault: model.isDefault,
    disabled: model.disabled,
    version: model.version,
    older: model.older,
    resolvedModel: model.resolvedModel,
  };
}

export function toAgentModels(listed: ListAgentModelsResponseDto): AgentModels {
  return {
    models: listed.models.map(toAgentModel),
    complete: listed.complete,
    hooksOff: listed.hooksOff,
  };
}
