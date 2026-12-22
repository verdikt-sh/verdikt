import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  DefinedRoute,
  FlowChoices,
  FlowDefinition,
  FrozenScript,
  NotifyScript,
  OutputDeclaration,
  SnapshotNotify,
  SnapshotOutput,
  SnapshotStep,
  StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenFlow } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import type { McpServer } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/session/domain/session/agent.catalog";

export interface SnapshotStepsInput {
  choices: FlowChoices;
  scripts: ReadonlyMap<string, FrozenScript>;
  servers: ReadonlyMap<string, McpServer>;
  subFlows: ReadonlyMap<string, FrozenFlow>;
}

function routeOf(route: DefinedRoute | null): StepRoute | null {
  if (route === null) {
    return null;
  }
  const { answer, next, max } = route;
  return { answer, next, max };
}

function frozenAt(
  path: string,
  scripts: ReadonlyMap<string, FrozenScript>,
): FrozenScript {
  const script = scripts.get(path) ?? null;
  if (script === null) {
    throw new ArgumentInvalidException(
      `the script ./${path} of a flow was not read at its launch`,
    );
  }
  return script;
}

function notifyOf(
  notify: NotifyScript | null,
  scripts: ReadonlyMap<string, FrozenScript>,
): SnapshotNotify | null {
  if (notify === null) {
    return null;
  }
  return {
    script: frozenAt(notify.path, scripts),
    with: notify.with,
    secrets: notify.secrets,
  };
}

function outputsOf(
  outputs: readonly OutputDeclaration[] | null,
  scripts: ReadonlyMap<string, FrozenScript>,
): SnapshotOutput[] | null {
  return (
    outputs?.map((output) => ({
      ...output,
      refresh:
        output.refresh === null ? null : frozenAt(output.refresh, scripts),
    })) ?? null
  );
}

function frozenServerOf(
  name: string,
  servers: ReadonlyMap<string, McpServer>,
): McpServer {
  const server = servers.get(name) ?? null;
  if (server === null) {
    throw new ArgumentInvalidException(
      `the MCP server ${name} of a flow was not declared at its launch`,
    );
  }
  return server;
}

@Injectable()
export class SnapshotStepsDomainService {
  public constructor(
    private readonly ids: StepIdDomainService,
    private readonly variants: VariantStepDomainService,
    private readonly joins: FlowJoinDomainService,
    private readonly agents: StepAgentDomainService,
    private readonly subFlows: SubFlowDomainService,
  ) {}

  public stepsOf(
    definition: FlowDefinition,
    { choices, scripts, servers, subFlows }: SnapshotStepsInput,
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
      if (step.kind === "ask") {
        return {
          kind: "ask",
          id,
          question: step.question,
          fields: step.fields,
          transition: "goes-on",
          foreach: null,
          outputs: null,
          route: routeOf(step.route),
          notify: notifyOf(step.notify, scripts),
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
          route: routeOf(step.route),
          notify: notifyOf(step.notify, scripts),
        };
      }
      if (step.kind === "merge") {
        return {
          kind: "merge",
          id,
          joins: joinsAt[index] ?? "",
          resolve: step.resolve,
          transition: "goes-on",
          foreach: null,
          outputs: null,
          route: routeOf(step.route),
          notify: null,
        };
      }
      if (step.kind === "skill") {
        return {
          kind: "skill",
          mcp: step.mcp.map((name) => frozenServerOf(name, servers)),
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
          outputs: outputsOf(step.outputs, scripts),
          route: routeOf(step.route),
          confirm: step.confirm,
          notify: notifyOf(step.notify, scripts),
        };
      }
      return {
        kind: "script",
        id,
        script: frozenAt(step.path, scripts),
        timeoutMs: step.timeoutMs,
        transition: "goes-on",
        outputs: outputsOf(step.outputs, scripts),
        route: routeOf(step.route),
        secrets: step.secrets,
        foreach: step.foreach,
        variantStep,
        confirm: step.confirm,
        notify: notifyOf(step.notify, scripts),
      };
    });
  }
}
