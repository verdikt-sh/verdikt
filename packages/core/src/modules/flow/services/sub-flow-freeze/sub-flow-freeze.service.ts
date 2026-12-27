import { Injectable } from "@nestjs/common";
import type { BroughtScript } from "@repo/core/modules/flow/domain/flow/brought-script.types";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import type {
  Flow,
  FlowChoices,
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
import type { SkillPick } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.types";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import {
  type FlowSkills,
  SkillFreezeService,
} from "@repo/core/modules/flow/services/skill-freeze/skill-freeze.service";
import {
  type TaskScripts,
  TaskScriptsService,
} from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import type { McpServer } from "@repo/core/modules/mcp-server/mcp-server.service";
import type { OfferedTool } from "@repo/core/modules/tool/tool.service";

export interface SubFlowFreezeInput {
  flow: Flow;
  origin: FlowOrigin;
  flows: readonly Flow[];
  origins: ReadonlyMap<string, FlowOrigin>;
  choices: FlowChoices;
  taskId: string | null;
  picks: readonly SkillPick[];
}

interface CalleeFreezeInput {
  callee: Flow;
  origin: FlowOrigin;
  choices: FlowChoices;
  task: TaskScripts | null;
}

interface FrozenCallee {
  flow: FrozenFlow;
  skills: FlowSkills;
  unread: UnreadScript[];
  brought: BroughtScript[];
  keepsTaskChange: boolean;
}

export interface FrozenLaunch {
  steps: SnapshotStepsInput;
  skills: FlowSkills;
  unread: UnreadScript[];
  brought: BroughtScript[];
  keepsTaskChange: boolean;
  tools: OfferedTool[];
}

@Injectable()
export class SubFlowFreezeService {
  public constructor(
    private readonly scripts: FlowScriptReadService,
    private readonly snapshotSteps: SnapshotStepsDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly entries: FlowEntryService,
    private readonly taskScripts: TaskScriptsService,
    private readonly skills: SkillFreezeService,
  ) {}

  public async frozenOf({
    flow,
    origin,
    flows,
    origins,
    choices,
    taskId,
    picks,
  }: SubFlowFreezeInput): Promise<FrozenLaunch> {
    const task = taskId === null ? null : await this.taskScripts.of(taskId);
    const [own, ownSkills] = await Promise.all([
      this.scripts.frozen({ flow, origin, task }),
      this.skills.frozenOf({ flow, origin, picks }),
    ]);
    const skills = { ...ownSkills };
    let { keepsTaskChange } = own;
    const brought = new Map(own.brought.map((one) => [one.path, one]));
    const unread = new Map(own.unread.map((one) => [one.path, one]));
    const frozen = new Map<string, FrozenFlow>();
    const tools = [...origin.tools];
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
          task,
        });
        frozen.set(step.flow, called.flow);
        tools.push(...calleeOrigin.tools);
        skills.frozen = [...skills.frozen, ...called.skills.frozen];
        skills.refusal ??= called.skills.refusal;
        keepsTaskChange ||= called.keepsTaskChange;
        for (const one of called.brought) {
          brought.set(one.path, one);
        }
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
        tools: origin.tools,
        subFlows: frozen,
      },
      skills,
      unread: [...unread.values()],
      brought: [...brought.values()],
      keepsTaskChange,
      tools,
    };
  }

  private async frozenFlowOf({
    callee,
    origin,
    choices,
    task,
  }: CalleeFreezeInput): Promise<FrozenCallee> {
    const definition = callee.definition;
    const [{ scripts, unread, brought, keepsTaskChange }, skills] =
      await Promise.all([
        this.scripts.frozen({ flow: callee, origin, task }),
        this.skills.frozenOf({ flow: callee, origin, picks: [] }),
      ]);
    const steps =
      definition === null
        ? []
        : this.snapshotSteps
            .stepsOf(definition, {
              choices,
              scripts,
              servers: this.serversOf(origin),
              tools: origin.tools,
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
        skillVersions: skills.versions,
        toolTrust: null,
      },
      skills,
      unread,
      brought,
      keepsTaskChange,
    };
  }

  private serversOf(origin: FlowOrigin): ReadonlyMap<string, McpServer> {
    return new Map(
      origin.servers.servers.map((server) => [server.name, server]),
    );
  }
}
