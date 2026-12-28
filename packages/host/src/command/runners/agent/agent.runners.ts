import type { RunnersOf } from "@repo/host/command/command-plan";
import { AgentListRunner } from "@repo/host/command/runners/agent/agent-list.runner";
import { AgentModelsRunner } from "@repo/host/command/runners/agent/agent-models.runner";

export const agentRunners: RunnersOf<"agent"> = {
  "agent list": new AgentListRunner(),
  "agent models": new AgentModelsRunner(),
};
