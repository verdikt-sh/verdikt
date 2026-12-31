import { Injectable } from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import type { FlowSnapshotLaunch } from "@repo/core/modules/flow/domain/flow/flow-snapshot-launch.types";
import {
  FlowNeedsOwnTaskException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  Flow,
  FlowLaunch,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OtherLabel } from "@repo/core/modules/flow/domain/flow/other-label.types";
import {
  FlowExpansionDomainService,
  type StepAddition,
} from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-label/flow-label.domain-service";
import { FlowSkillPickDomainService } from "@repo/core/modules/flow/domain/services/flow-skill-pick/flow-skill-pick.domain-service";
import {
  FlowTaskLabelDomainService,
  type GivenInputs,
} from "@repo/core/modules/flow/domain/services/flow-task-label/flow-task-label.domain-service";
import {
  type LaunchAgent,
  LaunchAgentDomainService,
} from "@repo/core/modules/flow/domain/services/launch-agent/launch-agent.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import { FlowServerApprovalService } from "@repo/core/modules/flow/services/flow-server-approval/flow-server-approval.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { FlowToolTrustService } from "@repo/core/modules/flow/services/flow-tool-trust/flow-tool-trust.service";
import { LaunchScriptService } from "@repo/core/modules/flow/services/launch-script/launch-script.service";
import { LaunchToolsService } from "@repo/core/modules/flow/services/launch-tools/launch-tools.service";
import type { LaunchableFlows } from "@repo/core/modules/flow/services/launchable-flows/launchable-flows.service";
import { SubFlowFreezeService } from "@repo/core/modules/flow/services/sub-flow-freeze/sub-flow-freeze.service";
import {
  type SessionPermissionMode,
  SessionService,
} from "@repo/core/modules/session/session.service";
import type { Label } from "@repo/sdk/label";

type ChosenInput = Pick<
  ExpandInput,
  "repoId" | "prompt" | "from" | "startRef" | "taskId"
>;

type FittedInput = Pick<
  ExpandInput,
  "prompt" | "inputs" | "taskId" | "ranWith"
>;

interface ChosenFlow {
  flow: Flow | null;
  listed: LaunchableFlows;
}

interface FittedFlow {
  flow: Flow;
  given: GivenInputs;
  others: OtherLabel[];
  labels: (started: readonly Label[]) => Label[];
}

export type TaskLabelsReader = (taskId: string) => Promise<readonly Label[]>;

@Injectable()
export class FlowLaunchService {
  private taskLabels: TaskLabelsReader = () => Promise.resolve([]);

  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly expansion: FlowExpansionDomainService,
    private readonly skillPicks: FlowSkillPickDomainService,
    private readonly freeze: SubFlowFreezeService,
    private readonly serverApprovals: FlowServerApprovalService,
    private readonly scripts: FlowScriptReadService,
    private readonly launchScripts: LaunchScriptService,
    private readonly launchTools: LaunchToolsService,
    private readonly toolTrusts: FlowToolTrustService,
    private readonly flowLabels: FlowLabelDomainService,
    private readonly keptLabels: FlowTaskLabelDomainService,
    private readonly providers: AgentProviderService,
    private readonly launchAgents: LaunchAgentDomainService,
    private readonly subFlows: SubFlowDomainService,
    private readonly sessions: SessionService,
  ) {}

  public readTaskLabelsWith(read: TaskLabelsReader): void {
    this.taskLabels = read;
  }

  public addition(): StepAddition {
    return this.expansion.addition();
  }

  public expand(input: ExpandInput): Promise<FlowLaunch | null> {
    return this.launchOf(input, { refuses: true });
  }

  public previewed(input: ExpandInput): Promise<FlowLaunch | null> {
    return this.launchOf(input, { refuses: false });
  }

  private async launchOf(
    input: ExpandInput,
    { refuses }: { refuses: boolean },
  ): Promise<FlowLaunch | null> {
    const { repoId, choices, from, startRef, taskId } = input;
    if (!input.prompt.trimStart().startsWith("/")) {
      return this.refuseFilledInputs(input.inputs);
    }
    const agent = await this.launchAgentOf(input);
    const { flow: chosen, listed } = this.givenTo(
      agent,
      await this.chosenIn({
        repoId,
        prompt: input.prompt,
        from,
        startRef,
        taskId,
      }),
    );
    const origin =
      chosen === null
        ? null
        : listed.origins.get(this.catalog.idOf(chosen.ref));
    if (chosen === null || origin === undefined || origin === null) {
      return this.refuseFilledInputs(input.inputs);
    }
    const { flow, given, labels, others } = await this.fittedTo(chosen, input);
    const refusal = refuses ? this.keptLabels.refusal(chosen, others) : null;
    if (refusal !== null) {
      throw new FlowNeedsOwnTaskException(refusal);
    }
    const { prompt, filled: inputs } = given;
    const played = this.skillPicks.pickedIn(flow, {
      prompt,
      filled: inputs,
    });
    const { steps, unread, brought, skills, keepsTaskChange, tools } =
      await this.freeze.frozenOf({
        ...listed,
        flow,
        origin,
        picks: played.picks,
        choices,
        taskId,
      });
    const launch = this.expansion.expanded({
      prompt,
      flows: [played.flow],
      filled: inputs,
      skills: origin.skills.filter((skill) => !skills.unread.has(skill)),
      outside: input.outside,
      ...steps,
    });
    if (launch === null) {
      return this.refuseFilledInputs(inputs);
    }
    const [servers, launchScript, used] = await Promise.all([
      this.serverApprovals.launched({
        steps: launch.flow.steps,
        repoId,
        startRef: listed.startRef,
        taskId,
      }),
      launch.onCheckout
        ? null
        : this.launchScripts.of({ repoId, startRef, taskId }),
      this.launchTools.of({
        repoId,
        startRef: listed.startRef,
        taskId,
        steps: launch.flow.steps,
        onCheckout: launch.onCheckout,
        tools,
      }),
    ]);
    const trusts = await this.toolTrusts.launched({
      flow: played.flow,
      listed,
      launch,
      used: used.tools,
      repoId,
      taskId,
    });
    const started = this.flowLabels.started(launch.flow);
    const permissions = this.within(input, launch.permissionMode);
    const flowRefusal =
      this.agentRefusalOf(agent, { flow, listed }) ?? launch.refused;
    return {
      ...launch,
      permissionMode: permissions.permissionMode,
      labels: labels(started.labels),
      otherLabels: others,
      flow: {
        ...launch.flow,
        brought: [...brought, ...used.brought],
        skillVersions: skills.versions,
        launch:
          launch.flow.launch === null
            ? null
            : {
                ...launch.flow.launch,
                agent: agent.agent,
                serverCode: servers.code,
                ...permissions,
              },
      },
      refused: flowRefusal ?? started.refused ?? skills.refusal,
      refusedOutside:
        flowRefusal === null &&
        this.isFromOutside(launch.flow, started.refusedInput),
      skills: skills.frozen,
      source:
        keepsTaskChange &&
        typeof from !== "string" &&
        origin.source?.kind === "working-tree"
          ? { kind: "worktree", launched: origin.source }
          : origin.source,
      launchScript,
      serverScripts: servers.scripts,
      suggestScripts: await this.scripts.suggesting({ flow, origin }),
      unread: [...unread, ...servers.unread, ...used.unread],
      tools: used.tools,
      trusts,
    };
  }

  private isFromOutside(
    { outside }: Pick<FlowLaunch["flow"], "outside">,
    input: string | null,
  ): boolean {
    return input !== null && outside?.inputs.includes(input) === true;
  }

  private within(
    { permissionCap = null }: Pick<ExpandInput, "permissionCap">,
    wished: SessionPermissionMode,
  ): Pick<FlowSnapshotLaunch, "permissionMode" | "permissionCap"> {
    const isPast =
      permissionCap !== null &&
      this.sessions.modes().isWider(wished, permissionCap);
    return { permissionMode: isPast ? permissionCap : wished, permissionCap };
  }

  private async launchAgentOf({
    stepsAgent = null,
    choices,
  }: ExpandInput): Promise<LaunchAgent> {
    return {
      agent: stepsAgent ?? (await this.providers.defaultAgent()),
      model: choices.model,
    };
  }

  private givenTo(
    agent: LaunchAgent,
    { flow, listed }: ChosenFlow,
  ): ChosenFlow {
    return {
      flow: flow === null ? null : this.launchAgents.given(flow, agent),
      listed: {
        ...listed,
        flows: listed.flows.map((one) => this.launchAgents.given(one, agent)),
      },
    };
  }

  private agentRefusalOf(
    { agent }: LaunchAgent,
    { flow, listed: { flows } }: { flow: Flow; listed: LaunchableFlows },
  ): string | null {
    return this.launchAgents.refusalOf(agent, {
      flow,
      called: (flow.definition?.steps ?? []).flatMap((step) => {
        const callee =
          step.kind === "flow"
            ? this.subFlows.calleeOf({ step, offered: flows })
            : null;
        return callee === null ? [] : [callee];
      }),
    });
  }

  private async fittedTo(
    chosen: Flow,
    { prompt, inputs, taskId, ...again }: FittedInput,
  ): Promise<FittedFlow> {
    const ranWith = again.ranWith ?? null;
    const taskLabels =
      taskId === null || (chosen.definition?.labels ?? []).length === 0
        ? []
        : await this.taskLabels(taskId);
    const flow = this.keptLabels.prefilled(chosen, taskLabels);
    const typed = { prompt, filled: inputs };
    return {
      flow,
      given:
        ranWith === null
          ? typed
          : this.keptLabels.givenAgain(chosen, { given: typed, taskLabels }),
      others: this.keptLabels.others(chosen, { ranWith, taskLabels }),
      labels: (started) =>
        flow.definition === null
          ? []
          : this.keptLabels.setIn(flow.definition, {
              started,
              given: ranWith === null ? typed : { prompt: "", filled: null },
              taskLabels,
            }),
    };
  }

  private async chosenIn({
    prompt,
    ...asked
  }: ChosenInput): Promise<ChosenFlow> {
    const listed = await this.catalog.launchable(asked);
    const flow = this.expansion.chosen({ prompt, flows: listed.flows });
    return asked.from === "base" && flow?.draft === true
      ? this.chosenIn({ ...asked, prompt, from: "local" })
      : { flow, listed };
  }

  private refuseFilledInputs(inputs: ExpandInput["inputs"]): null {
    if (inputs !== null) {
      throw new FlowNotFoundException(
        "the flow these inputs fill cannot be launched in this repository",
      );
    }
    return null;
  }
}
