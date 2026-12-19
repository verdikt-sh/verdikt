import type { FlowDetail, FlowStep } from "@repo/sdk";
import type { ReactNode } from "react";

import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { Badge } from "~/components/ui/badge";
import { buttonVariants } from "~/components/ui/button";
import { labelOf } from "~/features/new-task/lib/flow-form";
import { flowGraph } from "~/lib/flow-graph";
import { asksValue, inputNeedLabel, inputNeedOf } from "~/lib/flow-input";
import { stepCountOf } from "~/lib/flow-node";
import { STEP_KINDS, stepTitleOf } from "~/lib/flow-step";
import { MESSAGES } from "~/lib/messages";

function StepList({ steps }: { steps: readonly FlowStep[] }) {
  return (
    <ol aria-label="Steps" className="flex flex-col">
      {steps.map((step, index) => (
        <li key={step.id} className="flex h-7 items-center gap-2 text-item">
          <span className="w-5 shrink-0 text-right text-detail-muted tabular-nums">
            {index + 1}
          </span>
          <span className="min-w-0 truncate font-mono">
            {stepTitleOf(step)}
          </span>
          <span className="ml-auto shrink-0 text-detail-muted">
            {STEP_KINDS[step.kind]}
          </span>
        </li>
      ))}
    </ol>
  );
}

function PreviewGraph({ steps }: { steps: readonly FlowStep[] }) {
  const graph = flowGraph(
    steps.map(({ id, next }) => ({
      id,
      next: next.map((edge) => ({ ...edge, taken: false })),
    })),
  );
  return (
    <FlowGraphFrame graph={graph} focusOnShow={false}>
      {graph.nodes.map((box, index) => {
        const step = steps[index];
        return step === undefined ? null : (
          <PlacedBox key={box.id} box={box}>
            <span
              className={buttonVariants({
                variant: "graph-node",
                size: "graph-node",
              })}
            >
              <span className="min-w-0 truncate font-mono text-item">
                {stepTitleOf(step)}
              </span>
              <span className="truncate text-detail-muted">
                {STEP_KINDS[step.kind]}
              </span>
            </span>
          </PlacedBox>
        );
      })}
    </FlowGraphFrame>
  );
}

export function AsksFor({ flow }: { flow: FlowDetail }) {
  if (flow.inputs.length === 0) {
    return <p className="text-note-muted">Asks for nothing.</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-note-muted">Asks for</span>
      <ul aria-label="Asks for" className="flex flex-wrap gap-1.5">
        {flow.inputs.map((input) => (
          <li key={input.name}>
            <Badge variant="tag">
              {labelOf(input)}
              {asksValue(input) ? (
                <span aria-label="required" className="text-destructive">
                  *
                </span>
              ) : (
                <span className="text-detail-muted">
                  {inputNeedLabel(inputNeedOf(input))}
                </span>
              )}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FlowPreview({
  flow,
  runFrom = null,
}: {
  flow: FlowDetail;
  runFrom?: ReactNode;
}) {
  return (
    <PageSection
      title={flow.token}
      titleRole="heading"
      description={stepCountOf(flow.steps.length)}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <p className="truncate font-mono text-note-muted">{flow.path}</p>
        {flow.description !== null && (
          <p className="text-body">{flow.description}</p>
        )}
        {runFrom}
        <StepList steps={flow.steps} />
        <div className="overflow-hidden rounded-lg border">
          <PreviewGraph steps={flow.steps} />
        </div>
      </div>
    </PageSection>
  );
}

export function FlowNotLoaded({ failed }: { failed: boolean }) {
  return (
    <ErrorLine
      id="flow-error"
      text={MESSAGES[failed ? "FLOWS.NOT_LOADED" : "FLOW.NOT_FOUND"].text}
    />
  );
}
