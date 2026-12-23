import type { FlowDetail, FlowStep } from "@repo/sdk";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { PlacedBox } from "~/components/placed-box";
import { Button } from "~/components/ui/button";
import type { FormValues } from "~/features/new-task/lib/flow-form";
import { flowGraph } from "~/lib/flow-graph";
import {
  routesOf,
  runsInSession,
  STEP_KINDS,
  stepNameOf,
  stepSubjectOf,
  TRANSITIONS,
  withShownReferences,
} from "~/lib/flow-step";
import type { FlowView } from "~/lib/flow-view-storage";
import { listCountOf, variantStepLineOf } from "~/lib/run-again";
import { stepSettingsOf } from "~/lib/step-settings";

const NO_VALUES: FormValues = {};

const DOES = {
  skill: "Prompt",
  workflow: "Prompt",
  script: "Runs",
  flow: "Runs",
  ask: "Asks",
  choose: "Asks",
  merge: "Merges",
  unknown: "Does",
} as const satisfies Record<FlowStep["kind"], string>;

type FlowStepsProps = {
  flow: Pick<FlowDetail, "steps" | "defaults">;
  view: FlowView;
  values?: FormValues;
};

type Side = "top" | "bottom";

type StepProps = { step: FlowStep; defaults: FlowDetail["defaults"] };

function summaryOf(step: FlowStep, values: FormValues): string | null {
  if (step.variantStep) {
    return variantStepLineOf(listCountOf(values[step.listInput ?? ""] ?? ""));
  }
  const text = stepSubjectOf(step);
  return text === null ? null : withShownReferences(text);
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2">
      <dt className="text-note-muted">{label}</dt>
      <dd className="text-note wrap-anywhere whitespace-pre-wrap">
        {children}
      </dd>
    </div>
  );
}

function doesOf({ kind, skill, args, description }: FlowStep): string | null {
  if (kind === "script" || kind === "flow") {
    return skill;
  }
  return args ?? (kind === "skill" ? null : description);
}

function StepDetail({ step, defaults, id }: StepProps & { id: string }) {
  const models = useClaudeModels();
  const session = runsInSession(step);
  const does = doesOf(step);
  const routes = routesOf(step);
  return (
    <dl id={id} className="flex flex-col gap-1 pt-1 pr-3 pb-3 pl-9.5">
      {does !== null && (
        <Detail label={DOES[step.kind]}>
          <span className={step.kind === "script" ? "font-mono" : undefined}>
            {withShownReferences(does)}
          </span>
        </Detail>
      )}
      {session && (
        <Detail label="Model">
          {stepSettingsOf({ step, defaults, models: models.data?.models })}
        </Detail>
      )}
      <Detail label="Then">
        {routes === null
          ? TRANSITIONS[step.transition]
          : `${TRANSITIONS[step.transition]}: ${routes}`}
      </Detail>
    </dl>
  );
}

function StepRow({
  step,
  defaults,
  index,
  summary,
  open,
  onToggle,
}: StepProps & {
  index: number;
  summary: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <li
      data-open={open || undefined}
      className="rounded-lg data-open:bg-muted/60"
    >
      <Button
        variant="step-row"
        size="step-row"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
      >
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full border text-detail-muted tabular-nums">
          {index + 1}
        </span>
        <span className="max-w-3/5 min-w-0 truncate font-mono text-item">
          {stepNameOf(step)}
        </span>
        <span className="min-w-0 flex-1 truncate text-note-muted">
          {summary}
        </span>
        <span className="shrink-0 text-detail-muted">
          {STEP_KINDS[step.kind]}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded/button:rotate-90"
        />
      </Button>
      {open && <StepDetail id={id} step={step} defaults={defaults} />}
    </li>
  );
}

function StepsList({ flow, values = NO_VALUES }: Omit<FlowStepsProps, "view">) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <ol aria-label="Steps" className="flex flex-col p-2">
      {flow.steps.map((step, index) => (
        <StepRow
          key={step.id}
          step={step}
          index={index}
          defaults={flow.defaults}
          summary={summaryOf(step, values)}
          open={openId === step.id}
          onToggle={() => {
            setOpenId(openId === step.id ? null : step.id);
          }}
        />
      ))}
    </ol>
  );
}

function freeSideOf(box: HTMLElement, area: HTMLElement | null): Side {
  const shown = area?.getBoundingClientRect();
  if (shown === undefined) {
    return "bottom";
  }
  const { top, bottom } = box.getBoundingClientRect();
  return (top + bottom) / 2 > shown.top + shown.height / 2 ? "top" : "bottom";
}

function StepBox({
  step,
  picked,
  onPick,
}: {
  step: FlowStep;
  picked: boolean;
  onPick: (box: HTMLElement) => void;
}) {
  return (
    <Button
      variant="graph-box"
      size="graph-node"
      data-step={step.id}
      aria-pressed={picked}
      onClick={(event) => {
        onPick(event.currentTarget);
      }}
    >
      <span className="min-w-0 truncate font-mono text-item">
        {stepNameOf(step)}
      </span>
      <span className="truncate text-detail-muted">
        {STEP_KINDS[step.kind]}
      </span>
    </Button>
  );
}

function StepsGraph({
  flow: { steps, defaults },
}: Pick<FlowStepsProps, "flow">) {
  const id = useId();
  const area = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<{ id: string; side: Side } | null>(null);
  const picked = steps.find((step) => step.id === opened?.id) ?? null;
  const graph = flowGraph(
    steps.map(({ id: stepId, next }) => ({
      id: stepId,
      next: next.map((edge) => ({ ...edge, taken: false })),
    })),
  );
  return (
    <div ref={area} className="relative h-full">
      <FlowGraphFrame graph={graph} focusOnShow={false} look="bare">
        {graph.nodes.map((box, index) => {
          const step = steps[index];
          return step === undefined ? null : (
            <PlacedBox key={box.id} box={box}>
              <StepBox
                step={step}
                picked={step === picked}
                onPick={(shownBox) => {
                  setOpened(
                    step === picked
                      ? null
                      : {
                          id: step.id,
                          side: freeSideOf(shownBox, area.current),
                        },
                  );
                }}
              />
            </PlacedBox>
          );
        })}
      </FlowGraphFrame>
      {picked !== null && (
        <section
          aria-label={`Step ${stepNameOf(picked)}`}
          data-side={opened?.side}
          className="absolute inset-x-0 z-20 max-h-2/5 overflow-y-auto bg-card data-[side=bottom]:bottom-0 data-[side=bottom]:border-t data-[side=top]:top-0 data-[side=top]:border-b"
        >
          <p className="truncate pt-3 pl-9.5 font-mono text-item">
            {stepNameOf(picked)}
          </p>
          <StepDetail id={id} step={picked} defaults={defaults} />
        </section>
      )}
    </div>
  );
}

export function FlowSteps({ flow, view, ...props }: FlowStepsProps) {
  return view === "graph" ? (
    <StepsGraph flow={flow} />
  ) : (
    <StepsList flow={flow} {...props} />
  );
}
