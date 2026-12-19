import { Injectable } from "@nestjs/common";
import type {
  FlowLevel,
  SkillStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

export interface SkillStepCheck {
  step: SkillStep;
  index: number;
  skills: ReadonlySet<string>;
  level: FlowLevel;
  servers: McpDeclarations;
}

@Injectable()
export class SkillStepDomainService {
  public problemOf(check: SkillStepCheck): string | null {
    const { step, index, skills, level } = check;
    if (skills.has(step.skill)) {
      return this.serverProblem(check);
    }
    return level === "organisation"
      ? `Step ${index + 1} calls /${step.skill}, a skill the organisation plugin does not have.`
      : `Step ${index + 1} calls /${step.skill}, a skill this repo does not have.`;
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
