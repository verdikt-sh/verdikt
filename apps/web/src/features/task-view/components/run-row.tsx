import type { Amount } from "@repo/sdk";
import type { RunCodeAt, RunCodeCounts } from "@repo/sdk/checkpoint";
import { GitBranch } from "lucide-react";
import { useRef } from "react";

import { ChangeCounts } from "~/components/change-counts";
import { EllipsisMenu } from "~/components/ellipsis-menu";
import { RowAmount } from "~/components/row-amount";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { DropdownMenuItem } from "~/components/ui/dropdown-menu";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

const FILE = { one: "file", other: "files" };
const DOCUMENT = { one: "document", other: "documents" };

type Opener = HTMLElement | null;

function RunCounts({ counts }: { counts: RunCodeCounts }) {
  return (
    <>
      <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
        {counts.files === 0
          ? "No file changed"
          : formatCounted(counts.files, FILE)}
        {counts.files > 0 && (
          <ChangeCounts added={counts.added} removed={counts.removed} />
        )}
      </span>
      {counts.uncommitted > 0 && (
        <span className="shrink-0 tabular-nums">
          {formatCounted(counts.uncommitted, FILE)} not committed
        </span>
      )}
      {counts.documents > 0 && (
        <span className="shrink-0 tabular-nums">
          {formatCounted(counts.documents, DOCUMENT)}
        </span>
      )}
    </>
  );
}

export function RunRow({
  title,
  amount,
  code,
  counts,
  uncounted,
  comparedWith,
  onSee,
  onCompare,
  onWorkFrom,
}: {
  title: string;
  amount: Amount | null;
  code: RunCodeAt | null;
  counts: RunCodeCounts | null;
  uncounted: boolean;
  comparedWith: string | null;
  onSee: (opener: Opener) => void;
  onCompare: (opener: Opener) => void;
  onWorkFrom: (opener: Opener) => void;
}) {
  const menu = useRef<HTMLButtonElement>(null);
  const branch = code?.branch ?? null;
  const isLost = code?.source === null;
  const isAway = code?.source === "checkpoint";
  return (
    <li aria-label={title} className="flex items-center gap-1 px-3 py-2">
      <div className="mr-1 min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-item">{title}</span>
          {code?.source === "worktree" && (
            <Badge variant="yours">in the worktree</Badge>
          )}
        </div>
        <div className="flex min-h-4.5 min-w-0 flex-wrap items-center gap-x-3 text-detail-muted">
          {branch !== null && (
            <span className="flex min-w-0 items-center gap-1">
              <GitBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="sr-only">Branch </span>
              <span className="truncate font-mono">{branch}</span>
            </span>
          )}
          {isLost && <span>{MESSAGES["RUN_CODE.NOT_KEPT"].text}</span>}
          {code !== null && !isLost && uncounted && (
            <span>{MESSAGES["RUN_CODE.NOT_COUNTED"].text}</span>
          )}
          {!isLost && counts !== null && <RunCounts counts={counts} />}
        </div>
      </div>
      <span className="mr-2 flex shrink-0">
        <RowAmount amount={amount} />
      </span>
      {!isLost && (
        <Button
          variant="outline"
          size="sm"
          aria-label={`See code of ${title}`}
          onClick={(event) => {
            onSee(event.currentTarget);
          }}
        >
          See code
        </Button>
      )}
      <span className="flex size-7 shrink-0">
        {(isAway || comparedWith !== null) && (
          <EllipsisMenu label={`Actions of ${title}`} triggerRef={menu}>
            {isAway && (
              <DropdownMenuItem
                onSelect={() => {
                  onWorkFrom(menu.current);
                }}
              >
                Work from {title}…
              </DropdownMenuItem>
            )}
            {comparedWith !== null && (
              <DropdownMenuItem
                onSelect={() => {
                  onCompare(menu.current);
                }}
              >
                Compare with {comparedWith}
              </DropdownMenuItem>
            )}
          </EllipsisMenu>
        )}
      </span>
    </li>
  );
}
