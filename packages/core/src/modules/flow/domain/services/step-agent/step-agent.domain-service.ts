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
  AGENT_BEFORE_NAMES,
  type AgentName,
} from "@repo/core/modules/session/domain/session/agent.catalog";
import {
  isModelOfAnother,
  type PlayedWith,
  stepModelOf,
  type WrittenChoice,
} from "@repo/sdk/step-model";

@Injectable()
export class StepAgentDomainService {
  public agentOf(agent: AgentName | null): AgentName {
    return agent ?? AGENT_BEFORE_NAMES;
  }

  public modelOf(step: WrittenChoice, played: PlayedWith): string {
    return stepModelOf(step, { played, agents: AGENT_DESCRIPTIONS }).model;
  }

  public hasModel(agent: AgentName | null, model: string): boolean {
    return !isModelOfAnother(model, {
      agent: this.agentOf(agent),
      agents: AGENT_DESCRIPTIONS,
    });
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
