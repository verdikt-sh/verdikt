import type { FlowEntry } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

import { LocalDraftBadge } from "~/components/local-draft-badge";
import { Badge } from "~/components/ui/badge";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import {
  newTaskWith,
  OPEN_IN_EDITOR,
} from "~/features/flows/components/flow-menu";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";

export function FlowRow({ flow }: { flow: FlowEntry }) {
  const editor = useOpenFlowInEditor();
  const row = (
    <Link
      to="/flows/$flowId"
      params={{ flowId: flow.id }}
      className="grid h-10 grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-4 border-b px-4 text-item outline-none hover:bg-accent/50 focus-visible:bg-accent/50"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-mono">{flow.token}</span>
        {flow.extension === ".yml" && <Badge variant="file">.yml</Badge>}
        {flow.draft && <LocalDraftBadge />}
      </span>
      <span
        className={
          flow.problem === null
            ? "truncate text-note-muted"
            : "truncate text-note-muted text-destructive"
        }
      >
        {flow.problem ?? flow.description}
      </span>
      <span
        aria-label={`Steps: ${flow.chain.join(", ")}`}
        className="flex min-w-0 items-center gap-1.5 font-mono text-note-muted"
      >
        {flow.chain.map((skill, index) => (
          <Fragment key={`${String(index)}-${skill}`}>
            {index > 0 && (
              <ChevronRight
                aria-hidden="true"
                className="size-3 shrink-0 opacity-60"
              />
            )}
            <span className="truncate">{skill}</span>
          </Fragment>
        ))}
      </span>
    </Link>
  );
  if (editor === null && !flow.launchable) {
    return <li>{row}</li>;
  }
  return (
    <li>
      <ContextMenu modal={false}>
        <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
        <ContextMenuContent size="compact" className="w-52">
          {flow.launchable && (
            <ContextMenuItem asChild>
              <Link to="/new-task" search={{ flow: flow.id }}>
                {newTaskWith(flow.token)}
              </Link>
            </ContextMenuItem>
          )}
          {editor !== null && (
            <ContextMenuItem
              onSelect={() => {
                editor.open(flow.id);
              }}
            >
              {OPEN_IN_EDITOR}
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
    </li>
  );
}
