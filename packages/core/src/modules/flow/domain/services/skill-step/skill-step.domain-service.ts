import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type {
  FlowDefinition,
  FlowInput,
  FlowProblem,
  SkillStep,
  Step,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { SkillPickVO } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.vo";
import { SkillReferenceVO } from "@repo/core/modules/flow/domain/skill-reference/skill-reference.vo";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export interface SkillStepCheck {
  step: SkillStep;
  index: number;
  inputs: readonly FlowInput[];
  skills: ReadonlySet<string>;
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
  tool: "a tool:",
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
    return (
      this.skillProblem(check) ??
      this.mcpAgentProblem(check) ??
      this.serverProblem(check)
    );
  }

  private skillProblem(check: SkillStepCheck): string | null {
    const { step, index, skills } = check;
    if (!new SkillReferenceVO({ skill: step.skill }).isWritten()) {
      return this.pickedProblem(check);
    }
    return skills.has(step.skill)
      ? null
      : `Step ${index + 1} calls /${step.skill}, a skill this repo does not have.`;
  }

  private pickedProblem({
    step,
    index,
    inputs,
    skills,
  }: SkillStepCheck): string | null {
    const at = `Step ${index + 1} runs`;
    const name = new SkillReferenceVO({ skill: step.skill }).input();
    if (name === null) {
      return `${at} ${step.skill}: a skill: is a name, or \${{ inputs.<name> }} alone.`;
    }
    const input = inputs.find((one) => one.name === name) ?? null;
    if (input === null) {
      return `${at} ${step.skill}, but the flow has no input "${name}".`;
    }
    if (!input.types.includes("skill")) {
      return `${at} ${step.skill}, but the input "${name}" is not of type: skill.`;
    }
    const filled = input.default === "" ? null : input.default;
    if (!input.required && filled === null) {
      return `${at} ${step.skill}, but the input "${name}" may stay empty: give it required: true or a default:.`;
    }
    if (step.id === null) {
      return `${at} ${step.skill}, a skill known only at launch: give the step an id:.`;
    }
    const pick =
      filled === null ? null : new SkillPickVO({ text: filled }).picked();
    return filled === null || (pick !== null && skills.has(pick.skill))
      ? null
      : `${at} the input "${name}", whose default is /${pick?.skill ?? filled}, a skill this repo does not have.`;
  }

  public undeclaredServerIn(
    definition: FlowDefinition | null,
    servers: McpDeclarations,
  ): FlowProblem | null {
    for (const [index, step] of (definition?.steps ?? []).entries()) {
      const reason =
        step.kind === "skill"
          ? this.serverProblem({ step, index, servers })
          : null;
      if (reason !== null) {
        return FlowProblemVO.ofStep(reason, index);
      }
    }
    return null;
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
    const { agent } = step;
    if (agent !== null && !this.agents.has(agent, "resume")) {
      const label = this.agents.labelOf(agent);
      return `${at}, but ${label} can't go on from a conversation. Agents that can: ${this.agents.labelsWith("resume")}.`;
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
    const { agent } = played;
    if (agent === null) {
      return null;
    }
    for (const earlier of before) {
      const step = steps[earlier];
      const other = runsInSession(step) ? step.agent : null;
      if (other !== null && other !== agent) {
        return `${at}, but step ${String(earlier + 1)} runs with ${this.agents.labelOf(other)} and step ${String(index + 1)} with ${this.agents.labelOf(agent)}.`;
      }
    }
    return null;
  }

  public mcpAgentProblem({
    step,
    index,
  }: Pick<SkillStepCheck, "step" | "index">): string | null {
    const { agent } = step;
    const [server] = step.mcp;
    if (
      server === undefined ||
      agent === null ||
      this.agents.has(agent, "mcp")
    ) {
      return null;
    }
    const label = this.agents.labelOf(agent);
    return `Step ${index + 1} gives ${label} the MCP server ${server}, but ${label} can't use MCP servers. Agents that can: ${this.agents.labelsWith("mcp")}.`;
  }

  private serverProblem({
    step,
    index,
    servers,
  }: Pick<SkillStepCheck, "step" | "index" | "servers">): string | null {
    const declared = new Set(servers.servers.map((server) => server.name));
    const missing = step.mcp.find((name) => !declared.has(name)) ?? null;
    if (missing === null) {
      return null;
    }
    const reason = `Step ${index + 1} gives the agent the MCP server ${missing}, which neither .verdikt/mcp.yaml nor ~/.verdikt/mcp.yaml declares. Add it to .verdikt/mcp.yaml.`;
    return servers.problem === null ? reason : `${reason} ${servers.problem}`;
  }
}
