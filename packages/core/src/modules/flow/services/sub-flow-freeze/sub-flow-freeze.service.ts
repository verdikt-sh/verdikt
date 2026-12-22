import { Injectable } from "@nestjs/common";
import type {
  Flow,
  FlowChoices,
  FlowOrigin,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  FrozenFlow,
  FrozenStep,
} from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import {
  SnapshotStepsDomainService,
  type SnapshotStepsInput,
} from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import type { McpServer } from "@repo/core/modules/mcp-server/mcp-server.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export interface SubFlowFreezeInput {
  flow: Flow;
  origin: FlowOrigin;
  flows: readonly Flow[];
  origins: ReadonlyMap<string, FlowOrigin>;
  choices: FlowChoices;
  taskId: string | null;
}

interface CalleeFreezeInput {
  callee: Flow;
  origin: FlowOrigin;
  choices: FlowChoices;
  worktree: string | null;
}

export interface FrozenLaunch {
  steps: SnapshotStepsInput;
  unread: UnreadScript[];
}

@Injectable()
export class SubFlowFreezeService {
  public constructor(
    private readonly scripts: FlowScriptReadService,
    private readonly snapshotSteps: SnapshotStepsDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly entries: FlowEntryService,
    private readonly worktrees: WorktreeService,
  ) {}

  public async frozenOf({
    flow,
    origin,
    flows,
    origins,
    choices,
    taskId,
  }: SubFlowFreezeInput): Promise<FrozenLaunch> {
    const place = taskId === null ? null : await this.worktrees.placeOf(taskId);
    const worktree = place?.path ?? null;
    const own = await this.scripts.frozen({ flow, origin, worktree });
    const unread = new Map(own.unread.map((one) => [one.path, one]));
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
        const called = await this.frozenFlowOf({
          callee,
          origin: calleeOrigin,
          choices,
          worktree,
        });
        frozen.set(step.flow, called.flow);
        for (const one of called.unread) {
          unread.set(one.path, one);
        }
      }
    }
    return {
      steps: {
        choices,
        scripts: own.scripts,
        servers: this.serversOf(origin),
        subFlows: frozen,
      },
      unread: [...unread.values()],
    };
  }

  private async frozenFlowOf({
    callee,
    origin,
    choices,
    worktree,
  }: CalleeFreezeInput): Promise<{ flow: FrozenFlow; unread: UnreadScript[] }> {
    const definition = callee.definition;
    const { scripts, unread } = await this.scripts.frozen({
      flow: callee,
      origin,
      worktree,
    });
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
      flow: {
        ref: callee.ref,
        source: origin.source,
        inputs: definition?.inputs ?? [],
        requires: definition?.requires ?? [],
        steps,
      },
      unread,
    };
  }

  private serversOf(origin: FlowOrigin): ReadonlyMap<string, McpServer> {
    return new Map(
      origin.servers.servers.map((server) => [server.name, server]),
    );
  }
}
