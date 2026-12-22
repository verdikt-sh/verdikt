import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type {
  FlowLevel,
  FlowProblem,
  SkillStep,
  Step,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export interface SkillStepCheck {
  step: SkillStep;
  index: number;
  skills: ReadonlySet<string>;
  level: FlowLevel;
  servers: McpDeclarations;
}

export interface StepSessions {
  steps: readonly Step[];
  before: readonly ReadonlySet<number>[];
}

interface SessionCheck {
  step: SkillStep;
  session: Exclude<StepSession, "new">;
  index: number;
  steps: readonly Step[];
  before: ReadonlySet<number>;
}

const KIND_NAMES: Readonly<Record<Step["kind"], string>> = {
  skill: "a skill:",
  script: "a run:",
  ask: "an ask:",
  choose: "a choose:",
  merge: "a merge:",
  flow: "a flow:",
  workflow: "a workflow:",
  unknown: "a run:",
};

@Injectable()
export class SkillStepDomainService {
  public constructor(private readonly agents: StepAgentDomainService) {}

  public problemOf(check: SkillStepCheck): string | null {
    const { step, index, skills, level } = check;
    if (skills.has(step.skill)) {
      return this.mcpAgentProblem(check) ?? this.serverProblem(check);
    }
    return level === "organisation"
      ? `Step ${index + 1} calls /${step.skill}, a skill the organisation plugin does not have.`
      : `Step ${index + 1} calls /${step.skill}, a skill this repo does not have.`;
  }

  public sessionProblem({ steps, before }: StepSessions): FlowProblem | null {
    for (const [index, step] of steps.entries()) {
      if (step.kind !== "skill" || step.session === "new") {
        continue;
      }
      const reason = this.sessionReason({
        step,
        session: step.session,
        index,
        steps,
        before: before[index] ?? new Set(),
      });
      if (reason !== null) {
        return { ...FlowProblemVO.ofStep(reason, index), place: step.place };
      }
    }
    return null;
  }

  private sessionReason(check: SessionCheck): string | null {
    const { step, session, index, steps, before } = check;
    const at = `Step ${String(index + 1)} has session: ${session}`;
    const agent = this.agents.agentOf(step.agent);
    if (!this.agents.has(agent, "resume")) {
      const label = this.agents.labelOf(agent);
      return `${at}, but ${label} can't go on from a conversation yet; only ${this.agents.labelsWith("resume")} does.`;
    }
    if (index === 0) {
      return `${at}, but no step runs before it to go on from.`;
    }
    const runBefore = [...before].find(
      (earlier) => steps[earlier]?.kind !== "skill",
    );
    if (runBefore !== undefined) {
      const kind = KIND_NAMES[steps[runBefore]?.kind ?? "script"];
      return `${at}, but step ${String(runBefore + 1)}, ${kind} step, may run right before it and has no conversation.`;
    }
    return this.otherAgentReason(at, check);
  }

  private otherAgentReason(
    at: string,
    { step: played, index, steps, before }: SessionCheck,
  ): string | null {
    const agent = this.agents.agentOf(played.agent);
    for (const earlier of before) {
      const step = steps[earlier];
      const other = runsInSession(step)
        ? this.agents.agentOf(step.agent)
        : agent;
      if (other !== agent) {
        return `${at}, but step ${String(earlier + 1)} runs with ${this.agents.labelOf(other)} and step ${String(index + 1)} with ${this.agents.labelOf(agent)}.`;
      }
    }
    return null;
  }

  private mcpAgentProblem({ step, index }: SkillStepCheck): string | null {
    const agent = this.agents.agentOf(step.agent);
    const [server] = step.mcp;
    if (server === undefined || this.agents.has(agent, "mcp")) {
      return null;
    }
    const label = this.agents.labelOf(agent);
    return `Step ${index + 1} gives ${label} the MCP server ${server}, but ${label} can't use MCP servers yet; only ${this.agents.labelsWith("mcp")} does.`;
  }

  private serverProblem({
    step,
    index,
    level,
    servers,
  }: SkillStepCheck): string | null {
    const declared = new Set(servers.servers.map((server) => server.name));
    const missing = step.mcp.find((name) => !declared.has(name)) ?? null;
    if (missing === null) {
      return null;
    }
    const gives = `Step ${index + 1} gives the agent the MCP server ${missing}`;
    const reason =
      level === "organisation"
        ? `${gives}, which the organisation plugin's mcp.yaml does not declare.`
        : `${gives}, which neither .verdikt/mcp.yaml nor the organisation plugin's mcp.yaml declares.`;
    return servers.problem === null ? reason : `${reason} ${servers.problem}`;
  }
}
