import type { FlowEntry } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

import { FlowVersionBadge } from "~/components/flow-version-badge";
import { Badge } from "~/components/ui/badge";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { OPEN_IN_EDITOR } from "~/features/flows/components/flow-menu";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { pickedSkillWords } from "~/lib/flow-step";
import { formatCounted, type Noun } from "~/lib/format";

const INPUT: Noun = { one: "input", other: "inputs" };

function linkWords({ label }: FlowEntry["chain"][number]): string {
  return pickedSkillWords(label) ?? label;
}

function About({ flow }: { flow: FlowEntry }) {
  if (flow.problem !== null) {
    return (
      <span className="truncate text-note-muted text-destructive">
        {flow.problem}
      </span>
    );
  }
  if (flow.notReadyIn.length > 0) {
    return (
      <span className="truncate text-note-muted text-warning">
        Not ready in {flow.notReadyIn.map(({ repo }) => repo).join(", ")}
      </span>
    );
  }
  return <span className="truncate text-note-muted">{flow.description}</span>;
}

export function FlowRow({ flow }: { flow: FlowEntry }) {
  const editor = useOpenFlowInEditor();
  return (
    <li>
      <ContextMenu modal={false}>
        <ContextMenuTrigger asChild disabled={editor === null}>
          <Link
            to="/flows/$flowId"
            params={{ flowId: flow.id }}
            className="grid h-10 grid-cols-[minmax(0,12rem)_minmax(6rem,1fr)_minmax(0,auto)] items-center gap-4 border-b px-4 text-item outline-none hover:bg-accent/50 focus-visible:bg-accent/50"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-mono">{flow.token}</span>
              {flow.extension === ".yml" && <Badge variant="file">.yml</Badge>}
              <FlowVersionBadge flow={flow} />
            </span>
            <About flow={flow} />
            <span className="flex min-w-0 items-center gap-4">
              <span
                aria-label={`Steps: ${flow.chain.map(linkWords).join(", ")}`}
                className="flex min-w-0 items-center gap-1.5 font-mono text-note-muted"
              >
                {flow.chain.map((link, index) => (
                  <Fragment key={`${String(index)}-${link.label}`}>
                    {index > 0 && (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-3 shrink-0 opacity-60"
                      />
                    )}
                    <span className="truncate" title={link.path ?? undefined}>
                      {linkWords(link)}
                    </span>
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
        </ContextMenuTrigger>
        <ContextMenuContent size="compact" className="w-52">
          <ContextMenuItem
            onSelect={() => {
              editor?.open(flow.id);
            }}
          >
            {OPEN_IN_EDITOR}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </li>
  );
}
