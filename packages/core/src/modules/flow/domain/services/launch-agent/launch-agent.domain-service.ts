import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type {
  Flow,
  FlowDefinition,
  FlowProblem,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { RESOLVE_MODEL } from "@repo/core/modules/flow/domain/flow/merge.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { declaredOf } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { SkillStepDomainService } from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type { PlayedWith } from "@repo/sdk/step-model";

export interface LaunchAgent {
  agent: AgentName;
  model: string;
}

type PlayedFlow = Pick<Flow, "definition" | "ref">;

export interface PlayedFlows {
  flow: PlayedFlow;
  called: readonly PlayedFlow[];
}

@Injectable()
export class LaunchAgentDomainService {
  public constructor(
    private readonly agents: StepAgentDomainService,
    private readonly skillSteps: SkillStepDomainService,
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly ids: StepIdDomainService,
    private readonly routes: FlowRouteDomainService,
  ) {}

  public given(flow: Flow, launch: LaunchAgent): Flow {
    const { definition } = flow;
    return definition === null
      ? flow
      : {
          ...flow,
          definition: {
            ...definition,
            steps: definition.steps.map((step) =>
              this.givenTo(step, { ...launch, flowModel: definition.model }),
            ),
          },
        };
  }

  private givenTo(step: Step, played: PlayedWith): Step {
    if (runsInSession(step)) {
      return {
        ...step,
        agent: step.agent ?? played.agent,
        model: this.agents.modelOf(step, played),
      };
    }
    return step.kind === "merge"
      ? {
          ...step,
          resolve: {
            ...step.resolve,
            agent: step.resolve.agent ?? played.agent,
            model: this.agents.modelOf(step.resolve, {
              ...played,
              flowModel: RESOLVE_MODEL,
            }),
          },
        }
      : step;
  }

  public refusalOf(
    agent: AgentName,
    { flow, called }: PlayedFlows,
  ): string | null {
    if (!this.agents.isKnown(agent)) {
      return null;
    }
    const own = this.problemOf(flow);
    if (own !== null) {
      return own;
    }
    for (const one of called) {
      const problem = this.problemOf(one);
      if (problem !== null) {
        return `In /${one.ref.name}: ${problem}`;
      }
    }
    return null;
  }

  private problemOf({ definition }: Pick<Flow, "definition">): string | null {
    const problem =
      definition === null ? null : this.definitionProblemOf(definition);
    return problem === null ? null : new FlowProblemVO(problem).summary();
  }

  private definitionProblemOf({ steps }: FlowDefinition): FlowProblem | null {
    for (const [index, step] of steps.entries()) {
      const reason = this.stepProblemOf(step, index);
      if (reason !== null) {
        return FlowProblemVO.ofStep(reason, index);
      }
    }
    const ids = this.ids.idsOf(steps.map((step) => this.ids.sourceOf(step)));
    return this.skillSteps.sessionProblem({
      steps,
      before: this.routes.before(
        steps.map((step, index) => ({
          id: ids[index] ?? "",
          place: step.place,
          route: step.kind === "unknown" ? null : step.route,
          outputs: (declaredOf(step) ?? []).map(({ key }) => key),
        })),
      ),
    });
  }

  private stepProblemOf(step: Step, index: number): string | null {
    if (step.kind === "skill") {
      return this.skillSteps.mcpAgentProblem({ step, index });
    }
    return step.kind === "workflow"
      ? this.workflowSteps.problemOf({ step, index })
      : null;
  }
}
