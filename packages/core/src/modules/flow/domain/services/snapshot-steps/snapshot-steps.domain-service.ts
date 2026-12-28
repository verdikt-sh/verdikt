import { Injectable } from "@nestjs/common";
import type {
  FlowChoices,
  FlowDefinition,
  FlowLevel,
  FrozenScript,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { RESOLVE_MODEL } from "@repo/core/modules/flow/domain/flow/merge.types";
import type { FrozenFlow } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import type { McpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/session/domain/session/agent.catalog";
import type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface SnapshotStepsInput {
  choices: FlowChoices;
  scripts: ReadonlyMap<string, FrozenScript>;
  servers: ReadonlyMap<string, McpServer>;
  tools: readonly OfferedTool[];
  subFlows: ReadonlyMap<string, FrozenFlow>;
}

@Injectable()
export class SnapshotStepsDomainService {
  public constructor(
    private readonly ids: StepIdDomainService,
    private readonly variants: VariantStepDomainService,
    private readonly joins: FlowJoinDomainService,
    private readonly agents: StepAgentDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly frozen: FrozenStepDomainService,
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly toolSteps: ToolStepDomainService,
  ) {}

  public stepsOf(
    definition: FlowDefinition,
    {
      choices,
      scripts,
      servers,
      tools,
      subFlows,
      level,
    }: SnapshotStepsInput & { level: FlowLevel },
  ): SnapshotStep[] {
    const steps = definition.steps.flatMap((step) =>
      step.kind === "unknown" ? [] : [step],
    );
    const ids = this.ids.idsOf(steps.map((step) => this.ids.sourceOf(step)));
    const variantStepAt = this.variants.variantStepsOf(definition, {
      steps,
      ids,
    });
    const joinsAt = this.joins.joinsOf(steps, ids);
    return steps.map((step, index): SnapshotStep => {
      const id = ids[index] ?? step.id ?? "";
      const variantStep = variantStepAt[index] ?? null;
      if (step.kind === "flow") {
        return {
          ...this.subFlows.snapshotOf(step, { id, subFlows }),
          variantStep,
        };
      }
      if (step.kind === "workflow") {
        return this.workflowSteps.snapshotOf(step, {
          id,
          definition,
          choices,
          scripts,
          level,
          variantStep,
        });
      }
      if (step.kind === "tool") {
        return this.toolSteps.snapshotOf(step, {
          id,
          tools,
          scripts,
          variantStep,
        });
      }
      if (step.kind === "ask") {
        return {
          kind: "ask",
          id,
          question: step.question,
          fields: step.fields,
          transition: "goes-on",
          foreach: null,
          outputs: null,
          route: this.frozen.routeOf(step.route),
          notify: this.frozen.notifyOf(step.notify, scripts),
        };
      }
      if (step.kind === "choose") {
        return {
          kind: "choose",
          id,
          variants: step.variants,
          question: step.question,
          judge: step.judge,
          decides: step.decides,
          transition: "goes-on",
          foreach: null,
          outputs: null,
          route: this.frozen.routeOf(step.route),
          notify: this.frozen.notifyOf(step.notify, scripts),
        };
      }
      if (step.kind === "merge") {
        return {
          kind: "merge",
          id,
          joins: joinsAt[index] ?? "",
          resolve: {
            ...step.resolve,
            model:
              step.resolve.model ??
              (this.agents.isTaskAgent(step.resolve.agent)
                ? RESOLVE_MODEL
                : AGENT_DEFAULT_MODEL),
          },
          transition: "goes-on",
          foreach: null,
          outputs: null,
          route: this.frozen.routeOf(step.route),
          notify: null,
        };
      }
      if (step.kind === "skill") {
        return {
          kind: "skill",
          mcp: step.mcp.map((name) => this.frozen.serverOf(name, servers)),
          tools: this.toolSteps.namedBy(step.tools, tools),
          id,
          skill: step.skill,
          args: step.args,
          transition: step.transition,
          agent: step.agent,
          model: this.agents.isTaskAgent(step.agent)
            ? (step.model ?? definition.model ?? choices.model)
            : (step.model ?? AGENT_DEFAULT_MODEL),
          effort: step.effort ?? definition.effort ?? choices.effort,
          session: step.session,
          foreach: step.foreach,
          variantStep,
          outputs: this.frozen.outputsOf(step.outputs, scripts),
          route: this.frozen.routeOf(step.route),
          confirm: step.confirm,
          notify: this.frozen.notifyOf(step.notify, scripts),
        };
      }
      return {
        kind: "script",
        id,
        script: this.frozen.scriptAt(step.path, scripts),
        timeoutMs: step.timeoutMs,
        transition: "goes-on",
        outputs: this.frozen.outputsOf(step.outputs, scripts),
        route: this.frozen.routeOf(step.route),
        secrets: step.secrets,
        foreach: step.foreach,
        variantStep,
        confirm: step.confirm,
        notify: this.frozen.notifyOf(step.notify, scripts),
      };
    });
  }
}
