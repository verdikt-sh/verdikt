import { Injectable } from "@nestjs/common";
import type { FrozenScript } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface SuggesterInput {
  repoId: string;
  flow: string;
  input: string;
}

export interface SuggesterTrustInput extends SuggesterInput {
  fingerprint: string;
}

@Injectable()
export class FlowSuggestService {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly scripts: FlowScriptReadService,
    private readonly trusts: TrustService,
  ) {}

  public async suggester({
    repoId,
    flow: name,
    input,
  }: SuggesterInput): Promise<FrozenScript | null> {
    const { flows, origins } = await this.catalog.launchable(repoId, "base");
    const flow = flows.find((one) => one.ref.name === name) ?? null;
    const path =
      flow?.definition?.inputs.find((one) => one.name === input)?.suggest ??
      null;
    const origin =
      flow === null ? null : (origins.get(this.catalog.idOf(flow.ref)) ?? null);
    if (flow === null || path === null || origin === null) {
      return null;
    }
    return this.scripts.one({ flow, origin, path });
  }

  public async trust({
    fingerprint,
    ...input
  }: SuggesterTrustInput): Promise<boolean> {
    const script = await this.suggester(input);
    if (script === null) {
      return false;
    }
    const answer = await this.trusts.approve({
      root: script.root,
      script: script.path,
      content: script.content,
      fingerprint,
    });
    return answer.question === null;
  }
}
