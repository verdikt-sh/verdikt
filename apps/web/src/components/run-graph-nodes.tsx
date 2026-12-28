import type { StepWithRuns } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { useId } from "react";

import { StepAgent } from "~/components/app-shell/step-agent";
import { GraphFrameBox } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { RunGlyph } from "~/components/run-glyph";
import { buttonVariants } from "~/components/ui/button";
import { cn } from "~/lib/cn";
import type { GraphFrame, GraphNode } from "~/lib/flow-graph";
import { nextText, nodeTitle } from "~/lib/flow-node";
import { failureClass, statusLook } from "~/lib/run-status";
import { stepLink } from "~/lib/step-link";
import { stepLines, type StepLine } from "~/lib/step-runs";
import type { SubFlowSteps } from "~/lib/sub-flow-graph";

type LinkedStepNodeProps = {
  taskId: string;
  box: GraphNode;
  step: StepWithRuns;
  line: StepLine;
  current: boolean;
  joins?: boolean;
  opened?: boolean;
};

const KEEPS_ONE = "keeps one · merge: winner";

const KEEPS_ALL = "keeps all · merge: all";

export function subtitleOf(
  { line, step }: { line: StepLine; step: StepWithRuns },
  joins: boolean,
): string {
  if (joins) return step.kind === "merge" ? KEEPS_ALL : KEEPS_ONE;
  return [line.state, line.note].filter((part) => part !== null).join(" · ");
}

export function subtitleClass({ look }: StepLine): string {
  return cn("truncate text-detail-muted", failureClass(look));
}

export function LinkedStepNode({
  taskId,
  box,
  step,
  line,
  current,
  joins = false,
  opened = false,
}: LinkedStepNodeProps) {
  const id = useId();
  const target = line.stepRuns.at(-1)?.target ?? null;
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        <RunGlyph look={line.look} />
        <span className="min-w-0 truncate font-mono text-item">
          {nodeTitle(step)}
        </span>
        <StepAgent step={step} className="ml-auto text-muted-foreground" />
      </span>
      <span className={subtitleClass(line)}>
        {subtitleOf({ line, step }, joins)}
      </span>
    </>
  );
  const look = cn(
    buttonVariants({ variant: "graph-node", size: "graph-node" }),
  );
  return (
    <PlacedBox box={box}>
      {target === null || opened ? (
        <span
          data-step={step.id}
          data-reached={target !== null}
          aria-current={current ? "step" : undefined}
          className={look}
        >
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

export function SubFlowNodes({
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
          <LinkedStepNode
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
