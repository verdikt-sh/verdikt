import type { FlowEntry } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

import { LocalCopyBadge } from "~/components/local-copy-badge";
import { Badge } from "~/components/ui/badge";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { OPEN_IN_EDITOR } from "~/features/flows/components/flow-menu";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { formatCounted, type Noun } from "~/lib/format";

const INPUT: Noun = { one: "input", other: "inputs" };

function shortStepName(step: string): string {
  return step.slice(step.lastIndexOf("/") + 1);
}

export function FlowRow({ flow }: { flow: FlowEntry }) {
  const editor = useOpenFlowInEditor();
  const chain = flow.chain.map(shortStepName);
  const row = (
    <Link
      to="/flows/$flowId"
      params={{ flowId: flow.id }}
      className="grid h-10 grid-cols-[minmax(0,12rem)_minmax(6rem,1fr)_minmax(0,auto)] items-center gap-4 border-b px-4 text-item outline-none hover:bg-accent/50 focus-visible:bg-accent/50"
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
          aria-label={`Steps: ${chain.join(", ")}`}
          className="flex min-w-0 items-center gap-1.5 font-mono text-note-muted"
        >
          {chain.map((step, index) => (
            <Fragment key={`${String(index)}-${step}`}>
              {index > 0 && (
                <ChevronRight
                  aria-hidden="true"
                  className="size-3 shrink-0 opacity-60"
                />
              )}
              <span className="truncate">{step}</span>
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
  const menu = editor !== null && (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent size="compact" className="w-52">
        <ContextMenuItem
          onSelect={() => {
            editor.open(flow.id);
          }}
        >
          {OPEN_IN_EDITOR}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
  return <li>{editor === null ? row : menu}</li>;
}
