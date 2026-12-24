import type { RunStatus, StepTarget, StepWithRuns } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";

import { useFlowRunStep } from "~/api/flow.queries";
import { FlowGraphFrame, GraphFrameBox } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { RestartRunDialog } from "~/components/restart-run-dialog";
import { RunGlyph } from "~/components/run-glyph";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu";
import type { SubFlowSteps } from "~/features/task-view/lib/sub-flow-graph";
import { useRestartFrom } from "~/hooks/use-restart-from";
import { cn } from "~/lib/cn";
import type { FlowGraph, GraphFrame, GraphNode } from "~/lib/flow-graph";
import { nextText, nodeTitle } from "~/lib/flow-node";
import { restartOffered } from "~/lib/run-control";
import { failureClass, statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import { stepLines, type StepLine } from "~/lib/step-runs";

export type RunAt = { runId: string; seq: number; status: RunStatus };

type Nodes = {
  taskId: string;
  run: RunAt;
  steps: readonly StepWithRuns[];
  lines: readonly StepLine[];
  subFlows: ReadonlyMap<string, SubFlowSteps>;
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
  joins: boolean;
  picked: boolean;
  onPick: (stepId: string) => void;
  onRestart: (() => void) | null;
};

const KEEPS_ONE = "keeps one · merge: winner";

const KEEPS_ALL = "keeps all · merge: all";

const MERGE_STEP = "merge";

function subtitleOf(
  { line, step }: { line: StepLine; step: StepWithRuns },
  joins: boolean,
): string {
  if (joins) return step.does === MERGE_STEP ? KEEPS_ALL : KEEPS_ONE;
  return [line.state, line.note].filter((part) => part !== null).join(" · ");
}

function subtitleClass({ look }: StepLine): string {
  return cn("truncate text-detail-muted", failureClass(look));
}

function lastSessionOf(line: StepLine): StepTarget | null {
  return (
    line.stepRuns.findLast(({ target }) => target?.kind === "session")
      ?.target ?? null
  );
}

function NodeMenu({
  taskId,
  line,
  onRestart,
  children,
}: {
  taskId: string;
  line: StepLine;
  onRestart: (() => void) | null;
  children: ReactNode;
}) {
  const session = lastSessionOf(line);
  if (session === null && onRestart === null) {
    return children;
  }
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent size="compact" className="w-52">
        {session === null ? null : (
          <ContextMenuItem asChild>
            <Link {...stepLink(taskId, session)}>Open the last session</Link>
          </ContextMenuItem>
        )}
        {onRestart === null ? null : (
          <ContextMenuItem onSelect={onRestart}>
            Restart the run from here…
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

function RestartFromGraph({
  taskId,
  run,
  index,
  onClose,
}: {
  taskId: string;
  run: RunAt;
  index: number;
  onClose: () => void;
}) {
  const { step } = useFlowRunStep({ runId: run.runId, seq: run.seq });
  const restartFrom = useRestartFrom(taskId);
  if (step === null) {
    return null;
  }
  return (
    <RestartRunDialog
      flow={step.run}
      index={index}
      restarting={restartFrom.restarting}
      onRestart={(args) => {
        restartFrom.restart({ runId: step.run.runId, index, args }, onClose);
      }}
      onClose={onClose}
    />
  );
}

function StepNode({
  taskId,
  box,
  step,
  line,
  current,
  joins,
  picked,
  onPick,
  onRestart,
}: NodeProps) {
  const id = useId();
  return (
    <PlacedBox box={box}>
      <NodeMenu taskId={taskId} line={line} onRestart={onRestart}>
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
            <RunGlyph look={line.look} />
            <span className="min-w-0 truncate font-mono text-item">
              {nodeTitle(step)}
            </span>
            {line.pill !== null && (
              <span className="ml-auto shrink-0 text-detail-muted">
                {line.pill}
              </span>
            )}
          </span>
          <span className={subtitleClass(line)}>
            {subtitleOf({ line, step }, joins)}
          </span>
        </Button>
      </NodeMenu>
      <span id={id} className="sr-only">
        {nextText(step.next)}
      </span>
    </PlacedBox>
  );
}

function SubStepNode({
  taskId,
  box,
  step,
  line,
  current,
}: Omit<NodeProps, "joins" | "picked" | "onPick" | "onRestart">) {
  const id = useId();
  const target = line.stepRuns.at(-1)?.target ?? null;
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        <RunGlyph look={line.look} />
        <span className="min-w-0 truncate font-mono text-item">
          {nodeTitle(step)}
        </span>
      </span>
      <span className={subtitleClass(line)}>
        {subtitleOf({ line, step }, false)}
      </span>
    </>
  );
  const look = buttonVariants({ variant: "graph-node", size: "graph-node" });
  return (
    <PlacedBox box={box}>
      {target === null ? (
        <span data-step={step.id} data-reached="false" className={look}>
          {body}
        </span>
      ) : (
        <Link
          {...stepLink(taskId, target)}
          data-step={step.id}
          data-reached="true"
          aria-describedby={id}
          aria-current={current ? "step" : undefined}
          className={look}
        >
          {body}
        </Link>
      )}
      <span id={id} className="sr-only">
        {nextText(step.next)}
      </span>
    </PlacedBox>
  );
}

function SubFlowNodes({
  taskId,
  frame,
  subFlow,
}: {
  taskId: string;
  frame: GraphFrame;
  subFlow: SubFlowSteps;
}) {
  const lines = stepLines({ run: subFlow.steps, scripts: [], runSteps: [] });
  const current = statusLook(subFlow.sub.status).over
    ? null
    : subFlow.sub.stepIndex;
  return (
    <GraphFrameBox frame={frame}>
      {frame.nodes.map((box, index) => {
        const step = subFlow.steps.steps[index];
        const line = lines[index];
        if (step === undefined || line === undefined) return null;
        return (
          <SubStepNode
            key={box.id}
            taskId={taskId}
            box={box}
            step={step}
            line={line}
            current={index === current}
          />
        );
      })}
    </GraphFrameBox>
  );
}

function GraphNodes({ graph, nodes }: FlowGraphCanvasProps) {
  const { taskId, run, steps, lines, current, picked, onPick } = nodes;
  const [restartAt, setRestartAt] = useState<number | null>(null);
  const restarts = restartOffered(run.status);
  return (
    <>
      {graph.frames.map((frame) => {
        const subFlow = nodes.subFlows.get(frame.id);
        return subFlow === undefined ? null : (
          <SubFlowNodes
            key={frame.id}
            taskId={taskId}
            frame={frame}
            subFlow={subFlow}
          />
        );
      })}
      {graph.nodes.map((box) => {
        const index = steps.findIndex(({ id }) => id === box.id);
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
            joins={graph.joins.includes(step.id)}
            picked={step.id === picked}
            onPick={onPick}
            onRestart={
              restarts && line.status !== null
                ? () => {
                    setRestartAt(line.index);
                  }
                : null
            }
          />
        );
      })}
      {restartAt === null ? null : (
        <RestartFromGraph
          taskId={taskId}
          run={run}
          index={restartAt}
          onClose={() => {
            setRestartAt(null);
          }}
        />
      )}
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
