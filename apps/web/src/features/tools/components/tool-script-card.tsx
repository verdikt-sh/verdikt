import type { ToolDetail } from "@repo/sdk";
import { FileTerminal } from "lucide-react";

import { ChangeCounts } from "~/components/change-counts";
import { ScriptLines } from "~/components/script-lines";
import { Card } from "~/components/ui/card";
import { TrustBadge } from "~/features/tools/components/tool-badges";
import { formatDay } from "~/lib/date-format";
import { shownApproval } from "~/lib/tool-approval";

function authorOf({ changedBy, changedAt }: ToolDetail): string | null {
  return changedBy === null || changedAt === null
    ? null
    : `${changedBy}, ${formatDay(Date.parse(changedAt))}`;
}

export function ToolScriptCard({ tool }: { tool: ToolDetail }) {
  const { script, approval } = tool;
  return (
    <Card tone="code" size="list" className="max-h-56 min-h-0 shrink-0">
      <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-command">
        <FileTerminal
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="truncate font-mono">{script}</span>
        <TrustBadge trust={tool.trust} />
        {approval.diff !== null && (
          <ChangeCounts
            added={approval.diff.added}
            removed={approval.diff.removed}
          />
        )}
        <span className="ml-auto shrink-0 text-detail-muted">
          {authorOf(tool)}
        </span>
      </div>
      <ScriptLines
        label={script}
        content={shownApproval(approval.content)}
        diff={approval.diff}
        hunks
      />
    </Card>
  );
}
