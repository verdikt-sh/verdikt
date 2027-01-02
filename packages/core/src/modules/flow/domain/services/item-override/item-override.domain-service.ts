import { Injectable } from "@nestjs/common";
import type {
  Flow,
  FlowDefinition,
  FlowSnapshot,
  InputValue,
  ItemValue,
  SnapshotSkillStep,
  SnapshotStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import {
  type Budget,
  type ItemOverride,
  type VariantStep,
  budgetSchema,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import {
  AGENT_DEFAULT_MODEL,
  AGENT_NAMES,
  type AgentName,
  isAgentName,
} from "@repo/core/modules/session/domain/session/agent.catalog";
import {
  SESSION_EFFORTS,
  isSessionEffort,
} from "@repo/core/modules/session/domain/session/session.types";

export interface BudgetedStep {
  kind: Step["kind"] | SnapshotStep["kind"];
  agent: AgentName | null;
  variantStep: VariantStep | null;
}

export interface ItemCheck {
  item: ItemValue | null;
  step: Pick<SnapshotSkillStep, "agent" | "mcp" | "session">;
  skills: readonly string[] | null;
}

const OVERRIDES = [
  "agent",
  "skill",
  "model",
  "effort",
  "args",
  "budget",
] as const satisfies readonly (keyof ItemOverride)[];

@Injectable()
export class ItemOverrideDomainService {
  public constructor(
    private readonly references: FlowReferenceDomainService,
    private readonly variantSteps: VariantStepDomainService,
    private readonly agents: StepAgentDomainService,
  ) {}

  public overrideOf(item: ItemValue | null): ItemOverride {
    const effort = this.textOf(item, "effort");
    return {
      agent: this.textOf(item, "agent"),
      skill: this.textOf(item, "skill"),
      model: this.textOf(item, "model"),
      effort: effort !== null && isSessionEffort(effort) ? effort : null,
      args: this.textOf(item, "args"),
      budget: this.budgetFieldOf(item).data,
    };
  }

  public budgetOf(step: SnapshotStep, item: ItemValue | null): Budget | null {
    return this.declaredBudgetOf(
      {
        kind: step.kind,
        agent: step.kind === "skill" ? step.agent : null,
        variantStep: this.variantSteps.variantStepOf(step),
      },
      item,
    );
  }

  public declaredBudgetOf(
    { kind, agent, variantStep }: BudgetedStep,
    item: ItemValue | null,
  ): Budget | null {
    if (variantStep === null) {
      return null;
    }
    const override = this.overrideOf(item);
    const budget = override.budget ?? variantStep.budget;
    if (budget === null) {
      return null;
    }
    const counted =
      kind !== "script" &&
      kind !== "tool" &&
      this.agents.has(this.agents.agentOf(override.agent ?? agent), "usage");
    const tokens = counted ? budget.tokens : null;
    return budget.minutes === null && tokens === null
      ? null
      : { minutes: budget.minutes, tokens };
  }

  public applied(
    step: SnapshotSkillStep,
    item: ItemValue | null,
  ): SnapshotSkillStep {
    const override = this.overrideOf(item);
    const agent = override.agent ?? step.agent;
    const model =
      this.agents.agentOf(agent) === this.agents.agentOf(step.agent)
        ? step.model
        : AGENT_DEFAULT_MODEL;
    return {
      ...step,
      agent,
      skill: override.skill ?? step.skill,
      model:
        override.model !== null &&
        (override.agent !== null || this.agents.hasModel(agent, override.model))
          ? override.model
          : model,
      effort: override.effort ?? step.effort,
      args: override.args ?? step.args,
    };
  }

  public problemIn(
    { skills, outside }: Pick<FlowSnapshot, "skills" | "outside">,
    { item, step }: { item: ItemValue | null; step: SnapshotSkillStep },
  ): string | null {
    const set =
      item === null || typeof item === "string"
        ? null
        : (OVERRIDES.find((key) => key in item) ?? null);
    return item !== null &&
      set !== null &&
      this.references.readsOutside(step.foreach ?? "", outside)
      ? `The item ${this.references.labelOf(item)} came from outside and sets ${set}, which only the flow may set.`
      : this.problemOf({ item, step, skills });
  }

  public problemOf({ item, step, skills }: ItemCheck): string | null {
    if (item === null) {
      return null;
    }
    const label = this.references.labelOf(item);
    const skill = this.textOf(item, "skill");
    if (skill !== null && skills !== null && !skills.includes(skill)) {
      return `The item ${label} calls /${skill}, a skill this repo does not have.`;
    }
    const agentProblem = this.agentProblem(item, step);
    if (agentProblem !== null) {
      return `The item ${label} ${agentProblem}`;
    }
    const effort = this.textOf(item, "effort");
    if (effort !== null && !isSessionEffort(effort)) {
      return `The item ${label} asks for the effort ${effort}, which is none of ${SESSION_EFFORTS.join(", ")}.`;
    }
    const budget = this.budgetFieldOf(item);
    return budget.error === null
      ? null
      : `The item ${label} has a wrong budget: ${budget.error}.`;
  }

  public agentsOf(flow: Pick<FlowSnapshot, "steps" | "inputs">): AgentName[] {
    return [
      ...this.agentsIn(flow.steps, flow.inputs),
      ...flow.steps.flatMap((step) =>
        step.kind === "flow" ? this.agentsIn(step.flow.steps, []) : [],
      ),
    ];
  }

  public agentsDeclaredBy(
    { definition }: Pick<Flow, "definition">,
    offered: readonly Flow[],
  ): (AgentName | null)[] {
    const steps = definition?.steps ?? [];
    const called = steps.flatMap((step) =>
      step.kind === "flow"
        ? (offered.find(({ ref }) => ref.name === step.flow)?.definition
            ?.steps ?? [])
        : [],
    );
    return [
      ...new Set(
        [...steps, ...called].flatMap((step) => {
          if (step.kind === "merge") {
            return [step.resolve.agent];
          }
          return runsInSession(step) ? [step.agent] : [];
        }),
      ),
    ];
  }

  public modelsAskedBy(
    { definition }: Pick<Flow, "definition">,
    offered: readonly Flow[],
  ): string[] {
    const called = (definition?.steps ?? []).flatMap((step) =>
      step.kind === "flow"
        ? (offered.find(({ ref }) => ref.name === step.flow)?.definition ?? [])
        : [],
    );
    const asked = [...(definition === null ? [] : [definition]), ...called]
      .flatMap((flow) =>
        flow.steps.flatMap((step) => this.modelsOf(step, flow)),
      )
      .filter((model) => model !== null);
    return [...new Set(asked)];
  }

  private modelsOf(
    step: Step,
    { model, inputs }: FlowDefinition,
  ): (string | null)[] {
    if (step.kind === "merge") {
      return step.resolve.agent === null ? [step.resolve.model] : [];
    }
    if (!runsInSession(step) || step.agent !== null) {
      return [];
    }
    const own = step.model ?? model;
    const items =
      step.kind === "skill"
        ? this.itemsKnownAtStart(
            step.foreach,
            inputs.flatMap(({ name, default: value, types, secret }) =>
              value === null
                ? []
                : [{ name, value, type: types[0] ?? "text", secret }],
            ),
          )
        : null;
    return items === null || items.length === 0
      ? [own]
      : items.map((item) => {
          const override = this.overrideOf(item);
          return override.agent === null ? (override.model ?? own) : null;
        });
  }

  private agentsIn(
    steps: readonly SnapshotStep[],
    inputs: readonly InputValue[],
  ): AgentName[] {
    return steps.flatMap((step) => {
      if (step.kind === "merge") {
        return [this.agents.agentOf(step.resolve.agent)];
      }
      return runsInSession(step) ? this.agentsPlaying(step, inputs) : [];
    });
  }

  private agentsPlaying(
    step: Pick<SnapshotSkillStep, "agent" | "foreach">,
    inputs: readonly InputValue[],
  ): AgentName[] {
    const own = this.agents.agentOf(step.agent);
    const items = this.itemsKnownAtStart(step.foreach, inputs);
    return items === null
      ? [own]
      : items
          .map((item) => this.overrideOf(item).agent ?? own)
          .filter(isAgentName);
  }

  private itemsKnownAtStart(
    list: string | null,
    inputs: readonly InputValue[],
  ): ItemValue[] | null {
    const names = new Set(inputs.map(({ name }) => name));
    const known =
      list !== null &&
      this.references
        .referencesOf(list)
        .every(({ ref }) => ref?.kind === "input" && names.has(ref.name));
    return known
      ? this.references.listed(list, { inputs, outputs: {}, round: 1 })
      : null;
  }

  private agentProblem(
    item: ItemValue,
    { agent, mcp, session }: ItemCheck["step"],
  ): string | null {
    const named = this.textOf(item, "agent");
    if (named !== null && !isAgentName(named)) {
      return `asks for the agent ${named}, which is none of ${AGENT_NAMES.join(", ")}.`;
    }
    const played = this.agents.agentOf(named ?? agent);
    const label = this.agents.labelOf(played);
    if (mcp.length > 0 && !this.agents.has(played, "mcp")) {
      return `runs with ${label}, which can't use the step's MCP servers. Agents that can: ${this.agents.labelsWith("mcp")}.`;
    }
    if (session === "new") {
      return null;
    }
    if (!this.agents.has(played, "resume")) {
      return `runs with ${label}, which can't go on from a conversation. Agents that can: ${this.agents.labelsWith("resume")}.`;
    }
    const own = this.agents.agentOf(agent);
    return played === own
      ? null
      : `runs with ${label}, but its step has session: ${session} and goes on from a conversation of ${this.agents.labelOf(own)}.`;
  }

  private budgetFieldOf(item: ItemValue | null): {
    data: Budget | null;
    error: string | null;
  } {
    if (item === null || typeof item === "string" || !("budget" in item)) {
      return { data: null, error: null };
    }
    const parsed = budgetSchema.safeParse(item.budget);
    return parsed.success
      ? { data: parsed.data, error: null }
      : { data: null, error: parsed.error.issues[0]?.message ?? "invalid" };
  }

  private textOf(
    item: ItemValue | null,
    key: Exclude<keyof ItemOverride, "budget">,
  ): string | null {
    if (item === null || typeof item === "string") {
      return null;
    }
    const value = item[key];
    return typeof value === "string" && value.trim() !== ""
      ? value.trim()
      : null;
  }
}
