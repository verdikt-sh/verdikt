import type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface LaunchTools {
  root: string;
  branch: string | null;
  tools: OfferedTool[];
  needed: string[];
  unreadable: string[];
}
