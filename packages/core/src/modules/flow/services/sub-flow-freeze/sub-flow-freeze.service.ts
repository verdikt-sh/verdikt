import { Injectable } from "@nestjs/common";
import type {
  Flow,
  FlowChoices,
  FlowOrigin,
  FrozenScript,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  FrozenFlow,
  FrozenStep,
} from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import {
  SnapshotStepsDomainService,
  type SnapshotStepsInput,
} from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import type { McpServer } from "@repo/core/modules/mcp-server/mcp-server.service";

export interface SubFlowFreezeInput {
  flow: Flow;
  origin: FlowOrigin;
  flows: readonly Flow[];
  origins: ReadonlyMap<string, FlowOrigin>;
  choices: FlowChoices;
}

interface CalleeFreezeInput {
  callee: Flow;
  origin: FlowOrigin;
  choices: FlowChoices;
}

@Injectable()
export class SubFlowFreezeService {
  public constructor(
    private readonly scripts: FlowScriptReadService,
    private readonly snapshotSteps: SnapshotStepsDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly entries: FlowEntryService,
  ) {}

  public async frozenOf({
    flow,
    origin,
    flows,
    origins,
    choices,
  }: SubFlowFreezeInput): Promise<SnapshotStepsInput> {
    const frozen = new Map<string, FrozenFlow>();
    for (const step of flow.definition?.steps ?? []) {
      if (step.kind !== "flow" || frozen.has(step.flow)) {
        continue;
      }
      const callee = this.subFlows.calleeOf({ step, offered: flows });
      const calleeOrigin =
        callee === null
          ? undefined
          : origins.get(this.entries.idOf(callee.ref));
      if (callee !== null && calleeOrigin !== undefined) {
        frozen.set(
          step.flow,
          await this.frozenFlowOf({ callee, origin: calleeOrigin, choices }),
        );
      }
    }
    return {
      choices,
      scripts: await this.scripts.frozen({ flow, origin }),
      servers: this.serversOf(origin),
      subFlows: frozen,
    };
  }

  private async frozenFlowOf({
    callee,
    origin,
    choices,
  }: CalleeFreezeInput): Promise<FrozenFlow> {
    const definition = callee.definition;
    const scripts: ReadonlyMap<string, FrozenScript> =
      await this.scripts.frozen({ flow: callee, origin });
    const steps =
      definition === null
        ? []
        : this.snapshotSteps
            .stepsOf(definition, {
              choices,
              scripts,
              servers: this.serversOf(origin),
              subFlows: new Map(),
              level: callee.ref.level,
            })
            .flatMap((step): FrozenStep[] =>
              step.kind === "flow" ? [] : [step],
            );
    return {
      ref: callee.ref,
      source: origin.source,
      inputs: definition?.inputs ?? [],
      requires: definition?.requires ?? [],
      steps,
    };
  }

  private serversOf(origin: FlowOrigin): ReadonlyMap<string, McpServer> {
    return new Map(
      origin.servers.servers.map((server) => [server.name, server]),
    );
  }
}
