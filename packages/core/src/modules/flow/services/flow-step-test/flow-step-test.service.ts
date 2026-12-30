import { Inject, Injectable } from "@nestjs/common";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type {
  Flow,
  FlowInput,
  FrozenScript,
  InputValue,
  ScriptStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import type { PrepareStepTestResponseDto } from "@repo/core/modules/flow/queries/prepare-step-test/prepare-step-test.response.dto";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { flowDirOf } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import type { Place } from "@repo/core/modules/flow/services/flow-place/flow-place.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import {
  FlowStartCheckService,
  type StartQuestion,
} from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";

export interface StepTestTarget {
  flowId: string;
  stepId: string;
}

export interface StepTestPlace extends StepTestTarget {
  orgId: string | null;
}

export type StepTestFrom = { kind: "run"; at: Date } | { kind: "example" };

export interface StepTestPlan {
  flow: string;
  repoRoot: string | null;
  script: FrozenScript;
  secrets: string[];
  declared: string[] | null;
  timeoutMs: number;
  argument: string;
  inputs: InputValue[];
  from: StepTestFrom;
}

export interface StepTestTrustInput extends StepTestTarget {
  questions: readonly StartQuestion[];
}

interface ScriptStepFound {
  flow: Flow;
  place: Place;
  step: ScriptStep;
  script: FrozenScript;
}

interface LastLaunch {
  argument: string;
  inputs: ReadonlyMap<string, InputValue>;
  at: Date;
}

function exampleOf(input: FlowInput): string {
  return input.default ?? input.options[0] ?? "";
}

@Injectable()
export class FlowStepTestService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly catalog: FlowCatalogService,
    private readonly scripts: FlowScriptReadService,
    private readonly stepIds: StepIdDomainService,
    private readonly startCheck: FlowStartCheckService,
    private readonly taskTurns: FlowTaskTurnService,
  ) {}

  public async prepare(
    target: StepTestPlace,
  ): Promise<PrepareStepTestResponseDto | null> {
    const plan = await this.planOf(target);
    return plan === null
      ? null
      : {
          script: plan.script.path,
          inputs: plan.inputs.map(({ name, value, secret }) => ({
            name,
            value: secret ? "" : value,
            secret,
          })),
          argument: plan.argument,
          from: plan.from,
          check: await this.startCheck.prepareScript(plan),
        };
  }

  public async trust({
    questions,
    ...target
  }: StepTestTrustInput): Promise<number> {
    const found = await this.scriptStepOf(target);
    return found === null
      ? 0
      : this.startCheck.trustScript({
          script: found.script,
          secrets: found.step.secrets,
          questions,
        });
  }

  public async planOf({
    orgId,
    ...target
  }: StepTestPlace): Promise<StepTestPlan | null> {
    const found = await this.scriptStepOf(target);
    if (found === null) {
      return null;
    }
    const { flow, place, step, script } = found;
    const last = await this.lastLaunchOf(flow, orgId);
    return {
      flow: flow.ref.name,
      repoRoot: place.level === "project" ? place.repoPath : null,
      script,
      secrets: step.secrets,
      declared: step.outputs?.map(({ key }) => key) ?? null,
      timeoutMs: step.timeoutMs,
      argument: last?.argument ?? "",
      inputs: (flow.definition?.inputs ?? []).map((input) => ({
        name: input.name,
        value:
          last?.inputs.get(input.name)?.value ??
          (input.secret ? "" : exampleOf(input)),
        type: last?.inputs.get(input.name)?.type ?? input.types[0] ?? "text",
        secret: input.secret,
      })),
      from: last === null ? { kind: "example" } : { kind: "run", at: last.at },
    };
  }

  private async scriptStepOf({
    flowId,
    stepId,
  }: StepTestTarget): Promise<ScriptStepFound | null> {
    const found = await this.catalog.find(flowId);
    if (found === null) {
      return null;
    }
    const { place, locals } = found;
    const flow = locals.get(found.flow.ref.name)?.flow ?? found.flow;
    const step = this.stepOf(flow, stepId);
    if (flow.definition === null || step === null) {
      return null;
    }
    const script = await this.scripts.one({
      flow,
      origin: {
        source: place.level === "project" ? { kind: "working-tree" } : null,
        dir: flowDirOf(place),
        commit: null,
      },
      path: step.path,
    });
    return { flow, place, step, script };
  }

  private stepOf(flow: Flow, stepId: string): ScriptStep | null {
    const steps = flow.definition?.steps ?? [];
    const ids = this.stepIds.idsOf(
      steps.map((step) => this.stepIds.sourceOf(step)),
    );
    const step = steps[ids.indexOf(stepId)] ?? null;
    return step?.kind === "script" ? step : null;
  }

  private async lastLaunchOf(
    flow: Flow,
    space: string | null,
  ): Promise<LastLaunch | null> {
    const run = await this.runs.latestOf(flow.ref, (taskIds) =>
      this.taskTurns.inSpace(taskIds, space),
    );
    if (run === null) {
      return null;
    }
    const { argument, inputs } = run.snapshot;
    return {
      argument,
      inputs: new Map(inputs.map((input) => [input.name, input])),
      at: run.startedAt,
    };
  }
}
