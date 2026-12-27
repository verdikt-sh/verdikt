import type { ScriptLogLine } from "@repo/sdk";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { VirtualList } from "~/components/virtual-list";
import { useSelectedRows } from "~/hooks/use-selected-rows";
import { cn } from "~/lib/cn";
import type { FollowedLog } from "~/lib/followed-log";
import { MESSAGES } from "~/lib/messages";

const LINE_HEIGHT = 16;

const CHARACTERS_PER_LINE = 90;

function lineKey(line: ScriptLogLine): string {
  return String(line.n);
}

function lineHeight(line: ScriptLogLine): number {
  return Math.ceil(line.text.length / CHARACTERS_PER_LINE || 1) * LINE_HEIGHT;
}

function Lines({ log }: { log: FollowedLog }) {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [following, setFollowing] = useState(true);
  const selected = useSelectedRows(box, { rows: log.lines, rowKey: lineKey });
  const last = log.lines.at(-1);
  return (
    <div
      ref={setBox}
      role="log"
      aria-label="Log"
      className="max-h-64 w-full overflow-auto rounded-md bg-code py-2 font-mono text-detail"
      onScroll={(event) => {
        const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
        setFollowing(scrollTop + clientHeight >= scrollHeight - LINE_HEIGHT);
      }}
    >
      {log.dropped > 0 && (
        <div className="px-3 text-muted-foreground">
          {MESSAGES["SCRIPT.DROPPED"].text}
        </div>
      )}
      <VirtualList
        measured
        scrollParent={box}
        rows={log.lines}
        rowKey={lineKey}
        rowHeight={lineHeight}
        keepMounted={selected}
        keepVisible={following && last !== undefined ? lineKey(last) : null}
        renderRow={({ text }) => (
          <div className="px-3 wrap-anywhere whitespace-pre-wrap">
            {text || " "}
          </div>
        )}
      />
    </div>
  );
}

export function ToolLog({ log }: { log: FollowedLog }) {
  const [open, setOpen] = useState(false);
  if (log.lines.length === 0) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="ghost-muted"
        size="xs"
        aria-expanded={open}
        className="-ml-2"
        onClick={() => {
          setOpen(!open);
        }}
      >
        <ChevronRight
          aria-hidden="true"
          data-icon="inline-start"
          className={cn("transition-transform", open && "rotate-90")}
        />
        Log
      </Button>
      {open && <Lines log={log} />}
    </div>
  );
}
