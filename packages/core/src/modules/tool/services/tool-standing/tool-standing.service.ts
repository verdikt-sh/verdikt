import { Injectable } from "@nestjs/common";
import type { ShownTool } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import {
  type PlacedTool,
  ToolCatalogService,
  type ToolPlaceRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";

export type ToolStanding = "same" | "changed";

@Injectable()
export class ToolStandingService {
  public constructor(private readonly catalog: ToolCatalogService) {}

  public sinceShown(
    { tool, root }: PlacedTool,
    shown: ShownTool | null,
  ): ToolStanding {
    return shown === null ||
      (shown.fingerprint === tool.fingerprint &&
        shown.level === this.catalog.levelOf(root))
      ? "same"
      : "changed";
  }

  public async sinceChecked(
    { tool, path }: PlacedTool,
    ref: ToolPlaceRef,
  ): Promise<ToolStanding> {
    const now = await this.catalog.toRun(ref);
    return now?.path === path && now.tool.fingerprint === tool.fingerprint
      ? "same"
      : "changed";
  }
}
