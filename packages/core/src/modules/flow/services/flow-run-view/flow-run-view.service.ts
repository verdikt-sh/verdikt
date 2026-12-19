import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  RouteStop,
  StepStatus,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type {
  RunStatus,
  StepTarget,
  Transition,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";

export interface FlowRunSkillStepView {
  kind: "skill";
  skill: string;
  args: string | null;
  prompt: string;
  transition: Transition;
  status: StepStatus;
  round: number;
}

export interface FlowRunScriptStepView {
  kind: "script";
  id: string;
  path: string;
  transition: "goes-on";
  outputs: Record<string, string>;
  status: StepStatus;
  round: number;
}

export type FlowRunStepView = FlowRunSkillStepView | FlowRunScriptStepView;

export interface FlowRunView {
  runId: string;
  status: RunStatus;
  flowName: string;
  steps: FlowRunStepView[];
  seq: number;
  stepIndex: number;
  round: number;
  missing: string[];
  stop: RouteStop | null;
  done: boolean;
  upcoming: number | null;
  next: StepTarget | null;
}

@Injectable()
export class FlowRunViewService {
  public constructor(private readonly expansion: FlowExpansionDomainService) {}

  public of(run: FlowRunAggregate, seq: number): FlowRunView {
    const recorded = run.outputsById();
    const statuses = run.path().statuses();
    const after = run.path().routeAfter(seq);
    return {
      runId: run.id,
      status: run.status,
      flowName: run.snapshot.name,
      steps: run.snapshot.steps.map((step, index): FlowRunStepView => {
        const played = run.steps.findLast((play) => play.stepId === step.id);
        const status = statuses[index] ?? null;
        const round = played?.round ?? 0;
        return step.kind === "skill"
          ? {
              kind: "skill",
              skill: step.skill,
              args: step.args,
              prompt: this.expansion.promptOf(run.snapshot, {
                index,
                round,
                outputs:
                  played === undefined
                    ? recorded
                    : run.outputsBefore(played.seq),
                masked: true,
              }),
              transition: step.transition,
              status,
              round,
            }
          : {
              kind: "script",
              id: step.id,
              path: step.script.path,
              transition: "goes-on",
              outputs: { ...recorded[step.id]?.outputs },
              status,
              round,
            };
      }),
      seq,
      stepIndex: run.path().placeOf(seq),
      round: run.path().playAt(seq).round,
      missing: run.heldFor(seq),
      stop: run.currentStep()?.seq === seq ? run.path().stop() : null,
      done: after?.kind === "end",
      upcoming: after?.kind === "step" ? after.index : null,
      next: run.targetAt(seq + 1),
    };
  }
}
