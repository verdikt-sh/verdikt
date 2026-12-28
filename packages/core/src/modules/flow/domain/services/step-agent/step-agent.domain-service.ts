import { Injectable } from "@nestjs/common";
import {
  AGENT_DESCRIPTIONS,
  agentDescriptionOf,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";
import type { AgentStepCapability } from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import type {
  FlowSnapshot,
  SnapshotSkillStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type AgentName,
  TASK_AGENT,
} from "@repo/core/modules/session/domain/session/agent.catalog";

@Injectable()
export class StepAgentDomainService {
  public agentOf(agent: AgentName | null): AgentName {
    return agent ?? TASK_AGENT;
  }

  public isTaskAgent(agent: AgentName | null): boolean {
    return this.agentOf(agent) === TASK_AGENT;
  }

  public otherThanTask(agent: AgentName | null): AgentName | null {
    return this.isTaskAgent(agent) ? null : this.agentOf(agent);
  }

  public isKnown(agent: AgentName): boolean {
    return agentDescriptionOf(agent) !== null;
  }

  public has(agent: AgentName, capability: AgentStepCapability): boolean {
    return (
      agentDescriptionOf(agent)?.step.capabilities.includes(capability) ?? false
    );
  }

  public runsOnce(agent: AgentName | null): boolean {
    return agentDescriptionOf(this.agentOf(agent))?.step.runs === "unattended";
  }

  public reachedTools(
    { agent, tools }: Pick<SnapshotSkillStep, "agent" | "tools">,
    launch: FlowSnapshot["launch"],
  ): SnapshotSkillStep["tools"] {
    const under =
      agentDescriptionOf(this.agentOf(agent))?.step.runsCommandUnder ?? null;
    return under === null || under === launch?.permissionMode ? tools : [];
  }

  public labelOf(agent: AgentName): string {
    return agentDescriptionOf(agent)?.shortLabel ?? agent;
  }

  public labelsWith(capability: AgentStepCapability): string {
    const labels = AGENT_DESCRIPTIONS.filter(({ step }) =>
      step.capabilities.includes(capability),
    ).map(({ shortLabel }) => shortLabel);
    return new Intl.ListFormat("en-GB").format(labels);
  }
}
