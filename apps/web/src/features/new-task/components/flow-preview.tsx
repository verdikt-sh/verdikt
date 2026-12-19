import type { FlowDetail, FlowStep } from "@repo/sdk";

import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { Badge } from "~/components/ui/badge";
import { buttonVariants } from "~/components/ui/button";
import { labelOf } from "~/features/new-task/lib/flow-form";
import { flowGraph } from "~/lib/flow-graph";
import { stepCountOf } from "~/lib/flow-node";
import { MESSAGES } from "~/lib/messages";

const KINDS = {
  skill: "Session",
  script: "Script",
  unknown: "Unknown",
} as const satisfies Record<FlowStep["kind"], string>;

function titleOf(step: FlowStep): string {
  return step.kind === "skill" ? `/${step.skill}` : step.skill;
}

function StepList({ steps }: { steps: readonly FlowStep[] }) {
  return (
    <ol aria-label="Steps" className="flex flex-col">
      {steps.map((step, index) => (
        <li key={step.id} className="flex h-7 items-center gap-2 text-item">
          <span className="w-5 shrink-0 text-right text-detail-muted tabular-nums">
            {index + 1}
          </span>
          <span className="min-w-0 truncate font-mono">{titleOf(step)}</span>
          <span className="ml-auto shrink-0 text-detail-muted">
            {KINDS[step.kind]}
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
                {titleOf(step)}
              </span>
              <span className="truncate text-detail-muted">
                {KINDS[step.kind]}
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
              {input.required ? (
                <span aria-label="required" className="text-destructive">
                  *
                </span>
              ) : (
                <span className="text-detail-muted">optional</span>
              )}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FlowPreview({ flow }: { flow: FlowDetail }) {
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
