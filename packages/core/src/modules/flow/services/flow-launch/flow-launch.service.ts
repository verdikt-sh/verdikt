import { Injectable } from "@nestjs/common";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  Flow,
  FlowLaunch,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FlowExpansionDomainService,
  type StepAddition,
} from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-label/flow-label.domain-service";
import { FlowSkillPickDomainService } from "@repo/core/modules/flow/domain/services/flow-skill-pick/flow-skill-pick.domain-service";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import { FlowServerApprovalService } from "@repo/core/modules/flow/services/flow-server-approval/flow-server-approval.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { FlowToolTrustService } from "@repo/core/modules/flow/services/flow-tool-trust/flow-tool-trust.service";
import { LaunchScriptService } from "@repo/core/modules/flow/services/launch-script/launch-script.service";
import { LaunchToolsService } from "@repo/core/modules/flow/services/launch-tools/launch-tools.service";
import type { LaunchableFlows } from "@repo/core/modules/flow/services/launchable-flows/launchable-flows.service";
import { SubFlowFreezeService } from "@repo/core/modules/flow/services/sub-flow-freeze/sub-flow-freeze.service";

type ChosenInput = Pick<
  ExpandInput,
  "repoId" | "prompt" | "from" | "startRef" | "taskId"
>;

@Injectable()
export class FlowLaunchService {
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
  ) {}

  public addition(): StepAddition {
    return this.expansion.addition();
  }

  public async expand({
    repoId,
    prompt,
    choices,
    inputs,
    from,
    startRef,
    taskId,
  }: ExpandInput): Promise<FlowLaunch | null> {
    if (!prompt.trimStart().startsWith("/")) {
      return this.refuseFilledInputs(inputs);
    }
    const { flow, listed } = await this.chosenIn({
      repoId,
      prompt,
      from,
      startRef,
      taskId,
    });
    const origin =
      flow === null ? null : listed.origins.get(this.catalog.idOf(flow.ref));
    if (flow === null || origin === undefined || origin === null) {
      return this.refuseFilledInputs(inputs);
    }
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
    return {
      ...launch,
      labels: started.labels,
      flow: {
        ...launch.flow,
        brought: [...brought, ...used.brought],
        skillVersions: skills.versions,
        launch:
          launch.flow.launch === null
            ? null
            : { ...launch.flow.launch, serverCode: servers.code },
      },
      refused: launch.refused ?? started.refused ?? skills.refusal,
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

  private async chosenIn({ prompt, ...asked }: ChosenInput): Promise<{
    flow: Flow | null;
    listed: LaunchableFlows;
  }> {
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
