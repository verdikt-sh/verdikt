import type { ChangedStep, FlowComparison } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { ScriptLines } from "~/components/script-lines";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  StepTestButton,
  StepTestPanel,
} from "~/features/flows/components/step-test";
import {
  CHANGE_TONES,
  countLineOf,
  isDimmed,
  STEP_CHANGE_LABELS,
} from "~/lib/flow-change";
import { flowGraph } from "~/lib/flow-graph";
import { STEP_KINDS, stepTitleOf } from "~/lib/flow-step";

const LINK_CHANGED = "link changed";

function ChangeBadge({
  change,
  className,
  children,
}: {
  change: ChangedStep["change"];
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <Badge
      variant="change"
      data-tone={CHANGE_TONES[change]}
      className={className}
    >
      {children}
    </Badge>
  );
}

function ChangeLegend({ comparison }: { comparison: FlowComparison }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <p className="text-note-muted">
        <ChangeBadge change="added">+ added</ChangeBadge>{" "}
        <ChangeBadge change="changed">~ changed</ChangeBadge>{" "}
        <ChangeBadge change="removed">− removed</ChangeBadge> · a new link
        starts with a dot · the rest is dimmed · click a step to see its change
      </p>
      <p aria-label="What changed" className="text-note-muted">
        {countLineOf(comparison)}
      </p>
    </div>
  );
}

function StepChangePanel({
  flowId,
  step,
}: {
  flowId: string;
  step: ChangedStep;
}) {
  const [testing, setTesting] = useState(false);
  const testable = step.kind === "script" && step.change !== "removed";
  const hasLines = step.diff.added > 0 || step.diff.removed > 0;
  return (
    <section
      aria-label={`Change of ${stepTitleOf(step)}`}
      className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l p-4"
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate font-mono text-item">{step.id}</p>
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
        <div className="flex flex-wrap items-center gap-1.5">
          <ChangeBadge change={step.change}>
            {STEP_CHANGE_LABELS[step.change]}
          </ChangeBadge>
          {step.linkChanged && (
            <ChangeBadge change="changed">{LINK_CHANGED}</ChangeBadge>
          )}
        </div>
      </div>
      {step.description !== null && (
        <p className="text-note">{step.description}</p>
      )}
      <div className="flex flex-col gap-1.5">
        <p className="text-detail-muted">In the file · what changed</p>
        {hasLines ? (
          <div className="flex max-h-72 min-h-0 flex-col overflow-hidden rounded-md border">
            <ScriptLines label={step.id} content="" diff={step.diff} />
          </div>
        ) : (
          <p className="text-note-muted">Its lines are the same.</p>
        )}
      </div>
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

function ChangeNode({
  step,
  picked,
  onPick,
}: {
  step: ChangedStep;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <Button
      variant="graph-node"
      size="graph-node"
      data-step={step.id}
      data-change={step.change}
      data-tone={CHANGE_TONES[step.change]}
      aria-pressed={picked}
      data-dimmed={isDimmed(step)}
      onClick={onPick}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate font-mono text-item group-data-[change=removed]/button:line-through">
          {stepTitleOf(step)}
        </span>
        {step.change !== "same" && (
          <ChangeBadge change={step.change} className="ml-auto">
            {STEP_CHANGE_LABELS[step.change].toLowerCase()}
          </ChangeBadge>
        )}
        {step.linkChanged && (
          <ChangeBadge
            change="changed"
            className={step.change === "same" ? "ml-auto" : undefined}
          >
            {LINK_CHANGED}
          </ChangeBadge>
        )}
      </span>
      <span className="truncate text-detail-muted">
        {STEP_KINDS[step.kind]}
      </span>
    </Button>
  );
}

export function FlowChangeGraph({
  flowId,
  comparison,
}: {
  flowId: string;
  comparison: FlowComparison;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  const { steps } = comparison;
  const graph = flowGraph(
    steps.map(({ id, next }) => ({
      id,
      next: next.map((edge) => ({ ...edge, taken: false })),
    })),
  );
  const picked = steps.find((step) => step.id === pickedId) ?? null;
  return (
    <div className="flex flex-col gap-2">
      <ChangeLegend comparison={comparison} />
      {steps.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-note-muted">
          No step on either side.
        </p>
      ) : (
        <div className="flex min-h-80 overflow-hidden rounded-lg border">
          <div className="min-w-0 flex-1">
            <FlowGraphFrame graph={graph} focusOnShow={false}>
              {graph.nodes.map((box, index) => {
                const step = steps[index];
                return step === undefined ? null : (
                  <PlacedBox key={box.id} box={box}>
                    <ChangeNode
                      step={step}
                      picked={step.id === pickedId}
                      onPick={() => {
                        setPickedId(step.id === pickedId ? null : step.id);
                      }}
                    />
                  </PlacedBox>
                );
              })}
            </FlowGraphFrame>
          </div>
          {picked !== null && (
            <StepChangePanel key={picked.id} flowId={flowId} step={picked} />
          )}
        </div>
      )}
    </div>
  );
}
