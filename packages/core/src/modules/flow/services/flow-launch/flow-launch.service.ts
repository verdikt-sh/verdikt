import { Injectable } from "@nestjs/common";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FlowExpansionDomainService,
  type StepAddition,
} from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import { FlowServerApprovalService } from "@repo/core/modules/flow/services/flow-server-approval/flow-server-approval.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { SubFlowFreezeService } from "@repo/core/modules/flow/services/sub-flow-freeze/sub-flow-freeze.service";

@Injectable()
export class FlowLaunchService {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly expansion: FlowExpansionDomainService,
    private readonly freeze: SubFlowFreezeService,
    private readonly serverApprovals: FlowServerApprovalService,
    private readonly scripts: FlowScriptReadService,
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
    taskId,
  }: ExpandInput): Promise<FlowLaunch | null> {
    if (!prompt.trimStart().startsWith("/")) {
      return this.refuseFilledInputs(inputs);
    }
    const listed = await this.catalog.launchable(repoId, from);
    const flow = this.expansion.chosen({ prompt, flows: listed.flows });
    const origin =
      flow === null ? null : listed.origins.get(this.catalog.idOf(flow.ref));
    if (flow === null || origin === undefined || origin === null) {
      return this.refuseFilledInputs(inputs);
    }
    const { steps, unread } = await this.freeze.frozenOf({
      ...listed,
      flow,
      origin,
      choices,
      taskId,
    });
    const launch = this.expansion.expanded({
      prompt,
      flows: listed.flows,
      filled: inputs,
      skills: origin.skills,
      ...steps,
    });
    if (launch === null) {
      return this.refuseFilledInputs(inputs);
    }
    const servers = await this.serverApprovals.launched({
      steps: launch.flow.steps,
      repoId,
      taskId,
    });
    return {
      ...launch,
      source: origin.source,
      serverScripts: servers.scripts,
      suggestScripts: await this.scripts.suggesting({ flow, origin }),
      unread: [...unread, ...servers.unread],
    };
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
