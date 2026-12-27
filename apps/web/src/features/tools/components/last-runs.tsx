import type { ToolCall } from "@repo/sdk";
import { Ban, Check, X } from "lucide-react";
import { useState } from "react";

import { useToolCalls } from "~/api/tool.queries";
import { PageSection } from "~/components/app-shell/page";
import { ShowMore } from "~/components/show-more";
import { Button } from "~/components/ui/button";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { callerName, callStateOf } from "~/features/tools/lib/tool-call-text";
import { givenText } from "~/features/tools/lib/tool-values";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import type { ListedTool } from "~/lib/tool-ref";

const SHOWN = 5;

function StateIcon({ call }: { call: ToolCall }) {
  switch (callStateOf(call)) {
    case "passed": {
      return <Check aria-label="Passed" className="size-4 text-success" />;
    }
    case "failed": {
      return <X aria-label="Failed" className="size-4 text-destructive" />;
    }
    case "stopped": {
      return (
        <Ban aria-label="Stopped" className="size-3.5 text-muted-foreground" />
      );
    }
    case "refused": {
      return (
        <Ban aria-label="Not run" className="size-3.5 text-muted-foreground" />
      );
    }
    case "running": {
      return (
        <span role="img" aria-label="Running">
          <UploadingSpinner className="size-3.5 text-muted-foreground" />
        </span>
      );
    }
  }
}

export function LastRuns({
  listed,
  shownId,
  onPick,
}: {
  listed: ListedTool;
  shownId: string | null;
  onPick: (call: ToolCall) => void;
}) {
  const now = useNow();
  const [all, setAll] = useState(false);
  const runs = useToolCalls(listed);
  if (runs === null) return null;
  return (
    <PageSection title="Last runs" titleRole="heading">
      {runs.length === 0 ? (
        <p className="border-t pt-3 text-note-muted">Nobody ran it yet.</p>
      ) : (
        <ul aria-label="Last runs" className="border-t">
          {(all ? runs : runs.slice(0, SHOWN)).map((call) => (
            <li key={call.id} className="border-b">
              <Button
                variant="file-band"
                size="run-row"
                title="Fill the form with these values"
                aria-current={call.id === shownId ? "true" : undefined}
                onClick={() => {
                  onPick(call);
                }}
              >
                <StateIcon call={call} />
                <span className="truncate">{callerName(call.caller)}</span>
                <span className="truncate font-mono text-note-muted">
                  {givenText(call.given)}
                </span>
                <span className="text-note-muted tabular-nums">
                  {formatAge(new Date(call.startedAt ?? call.createdAt), now)}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {runs.length > SHOWN && (
        <div className="mt-1 -ml-2">
          <ShowMore
            unfolded={all}
            onToggle={() => {
              setAll(!all);
            }}
          />
        </div>
      )}
    </PageSection>
  );
}
