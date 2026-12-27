import { Link } from "@tanstack/react-router";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { ToolBadges } from "~/features/tools/components/tool-badges";
import { TOOL_COPIES, useCopyTool } from "~/features/tools/hooks/use-copy-tool";
import { useToolFile } from "~/features/tools/hooks/use-tool-file";
import { ownNameOf } from "~/features/tools/lib/tool-text";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { type ListedTool, toolSearchOf } from "~/lib/tool-ref";

export function ToolRow({
  listed,
  lastRun,
}: {
  listed: ListedTool;
  lastRun: string | null;
}) {
  const now = useNow();
  const { tool } = listed;
  const file = useToolFile(listed);
  const copy = useCopyTool(tool);
  return (
    <div role="listitem">
      <ContextMenu modal={false}>
        <ContextMenuTrigger asChild>
          <Link
            to="/flows/tools/$"
            params={{ _splat: tool.name }}
            search={toolSearchOf(listed)}
            className="grid h-10 grid-cols-[minmax(12rem,18rem)_minmax(0,1fr)_minmax(0,auto)] items-center gap-4 border-b pr-4 pl-10 text-item outline-none hover:bg-accent/50 focus-visible:bg-accent/50"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-mono">{ownNameOf(tool.name)}</span>
              <ToolBadges tool={tool} />
            </span>
            {tool.problem === null ? (
              <span className="truncate text-note-muted">
                {tool.description}
              </span>
            ) : (
              <span className="truncate text-note-muted text-destructive">
                {tool.problem.reason}
              </span>
            )}
            <span className="flex min-w-0 items-center gap-4 text-note-muted">
              <span className="w-16 shrink-0 text-right tabular-nums">
                {lastRun === null ? "Never" : formatAge(new Date(lastRun), now)}
              </span>
            </span>
          </Link>
        </ContextMenuTrigger>
        <ContextMenuContent size="compact" className="w-52">
          {TOOL_COPIES.map(({ what, label }) => (
            <ContextMenuItem
              key={what}
              onSelect={() => {
                copy(what);
              }}
            >
              {label}
            </ContextMenuItem>
          ))}
          {file.editor !== null && (
            <ContextMenuItem onSelect={file.open}>
              Open in editor
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
    </div>
  );
}
