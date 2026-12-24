import type { FlowStep, ProblemPlace } from "@repo/sdk";
import { useState } from "react";

import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  StepTestButton,
  StepTestPanel,
} from "~/features/flows/components/step-test";
import { cn } from "~/lib/cn";
import { flowGraph } from "~/lib/flow-graph";
import { STEP_KINDS, stepTitleOf } from "~/lib/flow-step";

function InTheFile({ place }: { place: ProblemPlace }) {
  return (
    <ol
      aria-label="Lines of the step"
      className="overflow-x-auto rounded-md bg-code py-2 font-mono text-detail"
    >
      {place.excerpt.map((line) => {
        const at = line.number === place.line;
        return (
          <li
            key={line.number}
            aria-current={at ? "true" : undefined}
            className={cn(
              "grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2 px-3",
              at && "bg-accent",
            )}
          >
            <span className="text-right text-muted-foreground tabular-nums">
              {line.number}
            </span>
            <span className="whitespace-pre">{line.text}</span>
          </li>
        );
      })}
    </ol>
  );
}

function StepPanel({ flowId, step }: { flowId: string; step: FlowStep }) {
  const [testing, setTesting] = useState(false);
  const testable = step.kind === "script";
  return (
    <section
      aria-label={`Step ${stepTitleOf(step)}`}
      className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l p-4"
    >
      <div className="flex flex-col gap-0.5">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate font-mono text-item">{stepTitleOf(step)}</p>
          {testable && (
            <StepTestButton
              stepId={step.id}
              open={testing}
              onToggle={() => {
                setTesting(!testing);
              }}
            />
          )}
        </div>
        <p className="text-detail-muted">{STEP_KINDS[step.kind]}</p>
        <Badge variant="yours">New</Badge>
      </div>
      {step.place !== null && (
        <div className="flex flex-col gap-1.5">
          <p className="text-detail-muted">In the file</p>
          <InTheFile place={step.place} />
        </div>
      )}
      {testable && testing && (
        <StepTestPanel
          flowId={flowId}
          stepId={step.id}
          onClose={() => {
            setTesting(false);
          }}
        />
      )}
    </section>
  );
}

export function NewFlowGraph({
  flowId,
  steps,
  writing,
}: {
  flowId: string;
  steps: readonly FlowStep[];
  writing: boolean;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  if (steps.length === 0) {
    return (
      <p className="rounded-lg border p-6 text-center text-note-muted">
        {writing ? "The first step shows here once it is written." : "No step."}
      </p>
    );
  }
  const graph = flowGraph(
    steps.map(({ id, next }) => ({
      id,
      next: next.map((edge) => ({ ...edge, taken: false })),
    })),
  );
  const picked = steps.find((step) => step.id === pickedId) ?? null;
  const lastId = steps.at(-1)?.id ?? null;
  return (
    <div className="flex min-h-80 overflow-hidden rounded-lg border">
      <div className="min-w-0 flex-1">
        <FlowGraphFrame graph={graph} focusOnShow={false}>
          {graph.nodes.map((box, index) => {
            const step = steps[index];
            return step === undefined ? null : (
              <PlacedBox key={box.id} box={box}>
                <Button
                  variant="graph-node"
                  size="graph-node"
                  data-step={step.id}
                  aria-pressed={step.id === pickedId}
                  aria-current={
                    writing && step.id === lastId ? "step" : undefined
                  }
                  onClick={() => {
                    setPickedId(step.id === pickedId ? null : step.id);
                  }}
                >
                  <span className="min-w-0 truncate font-mono text-item">
                    {stepTitleOf(step)}
                  </span>
                  <span className="truncate text-detail-muted">
                    {writing && step.id === lastId
                      ? "Being written"
                      : STEP_KINDS[step.kind]}
                  </span>
                </Button>
              </PlacedBox>
            );
          })}
        </FlowGraphFrame>
      </div>
      {picked !== null && (
        <StepPanel key={picked.id} flowId={flowId} step={picked} />
      )}
    </div>
  );
}
