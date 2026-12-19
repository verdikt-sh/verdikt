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
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { flowDirOf } from "@repo/core/modules/flow/services/flow-folder-read/flow-folder-read.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";

export interface StepTestTarget {
  flowId: string;
  stepId: string;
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
  ) {}

  public async planOf({
    flowId,
    stepId,
  }: StepTestTarget): Promise<StepTestPlan | null> {
    const found = await this.catalog.find(flowId);
    if (found === null) {
      return null;
    }
    const { place, locals } = found;
    const local = locals.get(found.flow.ref.name)?.flow ?? found.flow;
    const step = this.scriptStepOf(local, stepId);
    if (local.definition === null || step === null) {
      return null;
    }
    const script = await this.scripts.one({
      flow: local,
      origin: {
        source: place.level === "project" ? { kind: "working-tree" } : null,
        dir: flowDirOf(place),
      },
      path: step.path,
    });
    const last = await this.lastLaunchOf(local);
    return {
      flow: local.ref.name,
      repoRoot: place.level === "project" ? place.repoPath : null,
      script,
      secrets: step.secrets,
      declared: step.outputs?.map(({ key }) => key) ?? null,
      timeoutMs: step.timeoutMs,
      argument: last?.argument ?? "",
      inputs: local.definition.inputs.map((input) => ({
        name: input.name,
        value: input.secret
          ? ""
          : (last?.inputs.get(input.name)?.value ?? exampleOf(input)),
        type: last?.inputs.get(input.name)?.type ?? input.types[0] ?? "text",
        secret: input.secret,
      })),
      from: last === null ? { kind: "example" } : { kind: "run", at: last.at },
    };
  }

  private scriptStepOf(flow: Flow, stepId: string): ScriptStep | null {
    const steps = flow.definition?.steps ?? [];
    const ids = this.stepIds.idsOf(
      steps.map((step) => this.stepIds.sourceOf(step)),
    );
    const step = steps[ids.indexOf(stepId)] ?? null;
    return step?.kind === "script" ? step : null;
  }

  private async lastLaunchOf(flow: Flow): Promise<LastLaunch | null> {
    const run = await this.runs.latestOf(flow.ref);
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
