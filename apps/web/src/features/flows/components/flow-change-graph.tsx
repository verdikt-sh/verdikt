import type { ChangedStep, FlowComparison, ProblemPlace } from "@repo/sdk";
import { type ReactNode, useState } from "react";

import { StepAgent } from "~/components/app-shell/step-agent";
import {
  FlowGraphFrame,
  type FlowGraphLayout,
} from "~/components/flow-graph-frame";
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
  hasChange,
  isDimmed,
  STEP_CHANGE_LABELS,
} from "~/lib/flow-change";
import { flowGraph } from "~/lib/flow-graph";
import { stepNameOf, STEP_KINDS } from "~/lib/flow-step";

const SMALLEST_READ = 0.5;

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
        <ChangeBadge change="removed">− removed</ChangeBadge>
      </p>
      <p role="note" aria-label="What changed" className="text-note-muted">
        {countLineOf(comparison)}
      </p>
    </div>
  );
}

function InTheFile({ place }: { place: ProblemPlace }) {
  return (
    <ol
      aria-label="Lines of the step"
      className="overflow-x-auto rounded-md bg-code py-2 font-mono text-detail"
    >
      {place.excerpt.map((line) => (
        <li
          key={line.number}
          aria-current={line.number === place.line ? "true" : undefined}
          className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-2 px-3 aria-current:bg-accent"
        >
          <span className="text-right text-muted-foreground tabular-nums">
            {line.number}
          </span>
          <span className="whitespace-pre">{line.text}</span>
        </li>
      ))}
    </ol>
  );
}

function StepLines({ step }: { step: ChangedStep }) {
  if (step.diff.added > 0 || step.diff.removed > 0) {
    return (
      <div className="flex max-h-72 min-h-0 flex-col overflow-hidden rounded-md border">
        <ScriptLines label={step.id} content="" diff={step.diff} />
      </div>
    );
  }
  return step.place === null ? (
    <p className="text-note-muted">Its lines are the same.</p>
  ) : (
    <InTheFile place={step.place} />
  );
}

function StepChangePanel({
  flowId,
  step,
  layout,
}: {
  flowId: string;
  step: ChangedStep;
  layout: FlowGraphLayout;
}) {
  const [testing, setTesting] = useState(false);
  const testable = step.kind === "script" && step.change !== "removed";
  return (
    <section
      aria-label={`Change of ${stepNameOf(step)}`}
      data-layout={layout}
      className="flex shrink-0 flex-col gap-3 overflow-y-auto p-4 data-[layout=filled]:max-h-1/2 data-[layout=filled]:border-t data-[layout=framed]:w-80 data-[layout=framed]:border-l"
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
        <p className="text-detail-muted">
          {step.change === "same"
            ? "In the file"
            : "In the file · what changed"}
        </p>
        <StepLines step={step} />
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
  dimmed,
  picked,
  toned,
  onPick,
}: {
  step: ChangedStep;
  dimmed: boolean;
  toned: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <Button
      variant="graph-node"
      size="graph-node"
      data-step={step.id}
      data-change={step.change}
      data-tone={toned ? CHANGE_TONES[step.change] : undefined}
      aria-pressed={picked}
      data-dimmed={dimmed}
      onClick={onPick}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate font-mono text-item group-data-[change=removed]/button:line-through">
          {stepNameOf(step)}
        </span>
        <StepAgent step={step} className="text-muted-foreground last:ml-auto" />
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
  layout = "framed",
}: {
  flowId: string;
  comparison: FlowComparison;
  layout?: FlowGraphLayout;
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
  const compared = layout === "framed" || hasChange(comparison);
  const canvas = (
    <FlowGraphFrame
      graph={graph}
      focusOnShow={false}
      layout={layout}
      readable={SMALLEST_READ}
    >
      {graph.nodes.map((box, index) => {
        const step = steps[index];
        return step === undefined ? null : (
          <PlacedBox key={box.id} box={box}>
            <ChangeNode
              step={step}
              dimmed={compared && isDimmed(step)}
              picked={step.id === pickedId}
              toned={layout === "framed"}
              onPick={() => {
                setPickedId(step.id === pickedId ? null : step.id);
              }}
            />
          </PlacedBox>
        );
      })}
    </FlowGraphFrame>
  );
  const panel =
    picked === null ? null : (
      <StepChangePanel
        key={picked.id}
        flowId={flowId}
        step={picked}
        layout={layout}
      />
    );
  if (layout === "filled") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">{canvas}</div>
        {panel}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <ChangeLegend comparison={comparison} />
      {steps.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-note-muted">
          No step on either side.
        </p>
      ) : (
        <div className="flex min-h-80 overflow-hidden rounded-lg border">
          <div className="min-w-0 flex-1">{canvas}</div>
          {panel}
        </div>
      )}
    </div>
  );
}
