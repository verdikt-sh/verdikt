import type { ScriptDiff, ToolDetail, ToolTrust } from "@repo/sdk";
import { FileTerminal } from "lucide-react";

import { ChangeCounts } from "~/components/change-counts";
import { ScriptLines } from "~/components/script-lines";
import { Badge } from "~/components/ui/badge";
import { Card } from "~/components/ui/card";
import { cn } from "~/lib/cn";
import { formatDay } from "~/lib/date-format";

type ScriptToTrustCardProps = {
  script: string;
  trust: ToolTrust;
  content: string;
  diff: ScriptDiff | null;
  end: string | null;
  className?: string;
};

export function authorOf({
  changedBy,
  changedAt,
}: Pick<ToolDetail, "changedBy" | "changedAt">): string | null {
  return changedBy === null || changedAt === null
    ? null
    : `${changedBy}, ${formatDay(Date.parse(changedAt))}`;
}

export function TrustBadge({ trust }: { trust: ToolTrust }) {
  if (trust === "trusted") return null;
  return trust === "new" ? (
    <Badge variant="hint" title="You have not trusted this script yet.">
      New
    </Badge>
  ) : (
    <Badge variant="hint" title="It changed since you last trusted it.">
      Changed
    </Badge>
  );
}

export function ScriptToTrustCard({
  script,
  trust,
  content,
  diff,
  end,
  className,
}: ScriptToTrustCardProps) {
  return (
    <Card
      tone="code"
      size="list"
      className={cn("max-h-56 min-h-0 shrink-0", className)}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-command">
        <FileTerminal
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <span className="truncate font-mono">{script}</span>
        <TrustBadge trust={trust} />
        {diff !== null && (
          <ChangeCounts added={diff.added} removed={diff.removed} />
        )}
        <span className="ml-auto shrink-0 text-detail-muted">{end}</span>
      </div>
      <ScriptLines label={script} content={content} diff={diff} hunks />
    </Card>
  );
}
