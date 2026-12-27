import { Injectable } from "@nestjs/common";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import {
  type PlacedTool,
  ToolCatalogService,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

@Injectable()
export class ToolTrustService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly trust: TrustService,
  ) {}

  public async isTrusted({ tool, root }: PlacedTool): Promise<boolean> {
    const script = this.approvals.scriptOf(tool.name);
    const states = await this.trust.statesOf({
      root,
      scripts: [{ script, fingerprint: tool.fingerprint }],
    });
    return states.get(script) === "trusted";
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
