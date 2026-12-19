import type { StepTarget, StepWithRuns } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useRef } from "react";

import { ReadOnlyBadge } from "~/components/read-only-badge";
import { StatusGlyph } from "~/components/status-glyph";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import { ZoomControls } from "~/components/zoom-controls";
import { FlowGraphEdges } from "~/features/task-view/components/flow-graph-edges";
import { PlacedBox } from "~/features/task-view/components/placed-box";
import type { FlowGraph, GraphNode } from "~/features/task-view/lib/flow-graph";
import { nextText, nodeTitle } from "~/features/task-view/lib/flow-node";
import { useZoomPan } from "~/hooks/use-zoom-pan";
import { hostPlatform } from "~/lib/host";
import { statusLook } from "~/lib/run-status";
import { commandKeyOn } from "~/lib/shortcut-keys";
import { stepLink } from "~/lib/step-link";
import type { StepLine } from "~/lib/step-runs";

type Nodes = {
  taskId: string;
  steps: readonly StepWithRuns[];
  lines: readonly StepLine[];
  current: number | null;
  picked: string | null;
  onPick: (stepId: string) => void;
  focusOnShow: boolean;
};

type FlowGraphCanvasProps = { graph: FlowGraph; nodes: Nodes };

type NodeProps = {
  taskId: string;
  box: GraphNode;
  step: StepWithRuns;
  line: StepLine;
  current: boolean;
  picked: boolean;
  onPick: (stepId: string) => void;
};

const LARGEST_FIT = 1;

function subtitleOf(line: StepLine): string {
  return [line.state, line.note].filter((part) => part !== null).join(" · ");
}

function lastSessionOf(line: StepLine): StepTarget | null {
  return (
    line.stepRuns.findLast(({ target }) => target.kind === "session")?.target ??
    null
  );
}

function NodeMenu({
  taskId,
  line,
  children,
}: {
  taskId: string;
  line: StepLine;
  children: ReactNode;
}) {
  const session = lastSessionOf(line);
  if (session === null) {
    return children;
  }
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent size="compact" className="w-52">
        <ContextMenuItem asChild>
          <Link {...stepLink(taskId, session)}>Open the last session</Link>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function StepNode({
  taskId,
  box,
  step,
  line,
  current,
  picked,
  onPick,
}: NodeProps) {
  const id = useId();
  return (
    <PlacedBox box={box}>
      <NodeMenu taskId={taskId} line={line}>
        <Button
          variant="graph-node"
          size="graph-node"
          data-step={step.id}
          data-reached={line.status !== null}
          aria-describedby={id}
          aria-pressed={picked}
          aria-current={current ? "step" : undefined}
          onClick={() => {
            onPick(step.id);
          }}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <StatusGlyph status={statusLook(line.status).glyph} />
            <span className="min-w-0 truncate font-mono text-item">
              {nodeTitle(step)}
            </span>
            {line.pill !== null && (
              <span className="ml-auto shrink-0 text-detail-muted">
                {line.pill}
              </span>
            )}
          </span>
          <span className="truncate text-detail-muted">{subtitleOf(line)}</span>
        </Button>
      </NodeMenu>
      <span id={id} className="sr-only">
        {nextText(step.next)}
      </span>
    </PlacedBox>
  );
}

function GraphNodes({ graph, nodes }: FlowGraphCanvasProps) {
  const { taskId, steps, lines, current, picked, onPick } = nodes;
  return (
    <>
      {graph.nodes.map((box, index) => {
        const step = steps[index];
        const line = lines[index];
        if (step === undefined || line === undefined) return null;
        return (
          <StepNode
            key={box.id}
            taskId={taskId}
            box={box}
            step={step}
            line={line}
            current={index === current}
            picked={step.id === picked}
            onPick={onPick}
          />
        );
      })}
      {graph.end !== null && (
        <PlacedBox box={graph.end}>
          <Badge variant="hint">end</Badge>
        </PlacedBox>
      )}
    </>
  );
}

export function FlowGraphCanvas({ graph, nodes }: FlowGraphCanvasProps) {
  const canvas = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const level = useRef<HTMLSpanElement>(null);
  const zoom = useZoomPan(
    { canvas, layer, keys: canvas, level },
    {
      drawing: graph,
      enabled: true,
      wheel: "zooms-with-a-modifier",
      largestFit: LARGEST_FIT,
    },
  );
  const { focusOnShow } = nodes;
  useEffect(() => {
    if (focusOnShow) canvas.current?.focus();
  }, [focusOnShow]);
  return (
    <div
      role="group"
      aria-label="Flow graph"
      className="flex h-105 min-w-0 flex-1 flex-col"
    >
      <div className="flex items-center justify-between gap-2 border-b px-2 py-1">
        <ReadOnlyBadge />
        <p className="hidden text-detail-muted sm:block">
          {`Drag to move · ${commandKeyOn(hostPlatform)} + scroll to zoom`}
        </p>
        <ZoomControls zoom={zoom} level={level} />
      </div>
      <div
        ref={canvas}
        tabIndex={-1}
        data-zoom-canvas=""
        className="outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <div
          ref={layer}
          data-zoom-layer=""
          style={{
            "--box-width": `${graph.width}px`,
            "--box-height": `${graph.height}px`,
          }}
          className="h-(--box-height) w-(--box-width)"
        >
          <FlowGraphEdges graph={graph} />
          <GraphNodes graph={graph} nodes={nodes} />
        </div>
      </div>
    </div>
  );
}
