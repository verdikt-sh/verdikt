import type { StepTarget, StepWithRuns } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId } from "react";

import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { StatusGlyph } from "~/components/status-glyph";
import { Button } from "~/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import type { FlowGraph, GraphNode } from "~/lib/flow-graph";
import { nextText, nodeTitle } from "~/lib/flow-node";
import { statusLook } from "~/lib/run-status";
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
    </>
  );
}

export function FlowGraphCanvas({ graph, nodes }: FlowGraphCanvasProps) {
  return (
    <FlowGraphFrame graph={graph} focusOnShow={nodes.focusOnShow}>
      <GraphNodes graph={graph} nodes={nodes} />
    </FlowGraphFrame>
  );
}
