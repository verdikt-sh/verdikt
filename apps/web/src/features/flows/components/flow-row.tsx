import type { FlowEntry } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Plus } from "lucide-react";
import { Fragment } from "react";

import { LocalCopyBadge } from "~/components/local-copy-badge";
import { Badge } from "~/components/ui/badge";
import { buttonVariants } from "~/components/ui/button";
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
import { cn } from "~/lib/cn";
import { formatCounted, type Noun } from "~/lib/format";

const INPUT: Noun = { one: "input", other: "inputs" };

export function FlowRow({ flow }: { flow: FlowEntry }) {
  const editor = useOpenFlowInEditor();
  const row = (
    <Link
      to="/flows/$flowId"
      params={{ flowId: flow.id }}
      className={cn(
        "grid h-10 grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] items-center gap-4 border-b px-4 text-item outline-none group-hover:bg-accent/50 focus-visible:bg-accent/50",
        flow.launchable && "group-focus-within:pr-28 group-hover:pr-28",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="truncate font-mono">{flow.token}</span>
        {flow.extension === ".yml" && <Badge variant="file">.yml</Badge>}
        {flow.isNew ? (
          <Badge
            variant="yours"
            title="Written in Verdikt and not launched yet: nothing is pushed."
          >
            New
          </Badge>
        ) : (
          <LocalCopyBadge local={flow.local} />
        )}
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
      <span className="flex min-w-0 items-center gap-4">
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
        {flow.inputCount > 0 && (
          <span className="shrink-0 text-note-muted tabular-nums">
            {formatCounted(flow.inputCount, INPUT)}
          </span>
        )}
      </span>
    </Link>
  );
  const newTask = flow.launchable && (
    <Link
      to="/new-task"
      search={{ flow: flow.id }}
      className={buttonVariants({
        variant: "outline",
        size: "xs",
        className:
          "absolute top-1/2 right-4 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100",
      })}
    >
      <Plus aria-hidden="true" data-icon="inline-start" />
      New task
    </Link>
  );
  const menu = (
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
  );
  return (
    <li className="group relative">
      {editor === null && !flow.launchable ? row : menu}
      {newTask}
    </li>
  );
}
