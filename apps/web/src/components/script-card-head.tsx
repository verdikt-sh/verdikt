import type { ScriptDiff } from "@repo/sdk";
import { FileTerminal } from "lucide-react";
import type { ReactNode } from "react";

import { ChangeCounts } from "~/components/change-counts";

type ScriptCardHeadProps = {
  name: ReactNode;
  diff: ScriptDiff | null;
  place?: string;
  unchanged?: ReactNode;
};

export function ScriptCardHead({
  name,
  diff,
  place,
  unchanged,
}: ScriptCardHeadProps) {
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-command">
      <FileTerminal
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="truncate font-mono">{name}</span>
      {place === undefined ? null : (
        <span className="shrink-0 text-detail-muted">{place}</span>
      )}
      {diff === null ? (
        unchanged
      ) : (
        <ChangeCounts
          added={diff.added}
          removed={diff.removed}
          className="ml-auto"
        />
      )}
    </div>
  );
}
