import { Injectable } from "@nestjs/common";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  type PlacedTool,
  ToolCatalogService,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  TrustService,
  type TrustState,
} from "@repo/core/modules/trust/trust.service";

export interface OfferedToolsIn {
  root: string;
  tools: readonly OfferedTool[];
}

@Injectable()
export class ToolTrustService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly trust: TrustService,
  ) {}

  public async isTrusted(placed: PlacedTool): Promise<boolean> {
    return (await this.stateOf(placed)) === "trusted";
  }

  public async stateOf({ tool, root }: PlacedTool): Promise<TrustState> {
    const script = this.approvals.scriptOf(tool.name);
    const states = await this.trust.statesOf({
      root,
      scripts: [{ script, fingerprint: tool.fingerprint }],
    });
    return states.get(script) ?? "new";
  }

  public async untrustedIn({
    root,
    tools,
  }: OfferedToolsIn): Promise<OfferedTool[]> {
    const states = await this.trust.statesOf({
      root,
      scripts: tools.map(({ name, fingerprint }) => ({
        script: this.approvals.scriptOf(name),
        fingerprint,
      })),
    });
    return tools.filter(
      ({ name }) => states.get(this.approvals.scriptOf(name)) !== "trusted",
    );
  }

  public async approveShown(
    placed: PlacedTool | null,
    fingerprint: string,
  ): Promise<boolean> {
    if (placed?.tool.fingerprint !== fingerprint) {
      return false;
    }
    await this.approve(placed);
    return true;
  }

  public async approve({
    tool,
    root,
  }: Pick<PlacedTool, "tool" | "root">): Promise<void> {
    await this.trust.approve({
      root,
      script: this.approvals.scriptOf(tool.name),
      content: this.approvals.textOf(tool, tool.helpers),
      fingerprint: tool.fingerprint,
    });
    this.catalog.changed();
  }
}
