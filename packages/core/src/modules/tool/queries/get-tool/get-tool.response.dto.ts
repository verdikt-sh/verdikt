import type { FoundSecret } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { ToolResponseDto } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import type { ScriptDiff } from "@repo/core/modules/trust/trust.service";

export interface ToolDiff extends ScriptDiff {
  files: string[];
}

export interface ToolPageResponseDto extends ToolResponseDto {
  source: string;
  approval: {
    fingerprint: string;
    content: string;
    diff: ToolDiff | null;
    holdsMore: boolean;
    loadsOutside: boolean;
  };
  changedBy: string | null;
  changedAt: Date | null;
  runsIn: string;
}

export interface GetToolResponseDto extends ToolPageResponseDto {
  foundSecrets: FoundSecret[];
  envFileUnreadable: boolean;
}
