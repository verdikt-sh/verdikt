import type { ToolResponseDto } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import type { ScriptDiff } from "@repo/core/modules/trust/trust.service";

export interface GetToolResponseDto extends ToolResponseDto {
  source: string;
  approval: {
    fingerprint: string;
    content: string;
    diff: ScriptDiff | null;
  };
  changedBy: string | null;
  changedAt: Date | null;
  runsIn: string | null;
}
