import { Injectable } from "@nestjs/common";
import type { FrozenScript } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowScriptReadService } from "@repo/core/modules/flow/services/flow-script-read/flow-script-read.service";

export interface SuggesterInput {
  repoId: string;
  flow: string;
  input: string;
  startRef: string | null;
}

@Injectable()
export class FlowSuggestService {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly scripts: FlowScriptReadService,
  ) {}

  public async suggester({
    repoId,
    flow: name,
    input,
    startRef,
  }: SuggesterInput): Promise<FrozenScript | null> {
    const { flows, origins } = await this.catalog.launchable({
      repoId,
      from: "base",
      startRef,
      taskId: null,
    });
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
}
