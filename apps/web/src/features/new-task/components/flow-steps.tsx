import type { FlowDetail, FlowStep } from "@repo/sdk";
import { ChevronRight, X } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";

import { FlowModelNote } from "~/components/app-shell/flow-model-note";
import { StepAgent } from "~/components/app-shell/step-agent";
import { FlowGraphFrame } from "~/components/flow-graph-frame";
import { LongText } from "~/components/long-text";
import { PlacedBox } from "~/components/placed-box";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { useStartLike } from "~/features/new-task/hooks/use-start-like";
import { useStepSettings } from "~/hooks/use-step-settings";
import { cn } from "~/lib/cn";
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

const DOES = {
  skill: "Prompt",
  workflow: "Prompt",
  script: "Runs",
  flow: "Runs",
  tool: "Runs",
  ask: "Asks",
  choose: "Asks",
  merge: "Merges",
  unknown: "Does",
} as const satisfies Record<FlowStep["kind"], string>;

type FlowStepsProps = {
  flow: Pick<FlowDetail, "id" | "steps" | "defaults" | "modelsAsked">;
  view: FlowView;
  besideList?: boolean;
};

type StepProps = {
  step: FlowStep;
  defaults: FlowDetail["defaults"];
  playedBy: string | null;
};

type ShownStepsProps = Pick<FlowStepsProps, "flow"> &
  Pick<StepProps, "playedBy">;

function summaryOf(step: FlowStep): string | null {
  const text = step.kind === "skill" ? step.args : stepSubjectOf(step);
  return text === null ? null : withShownReferences(text);
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2">
      <dt className="text-note-muted">{label}</dt>
      <dd className="text-note-muted wrap-anywhere text-foreground whitespace-pre-wrap">
        {children}
      </dd>
    </div>
  );
}

function doesOf({ kind, skill, args, description }: FlowStep): string | null {
  if (kind === "script" || kind === "flow" || kind === "tool") {
    return skill;
  }
  return args ?? (kind === "skill" ? null : description);
}

function givenOf({ with: values, arguments: list }: FlowStep): string | null {
  const lines = [
    ...Object.entries(values ?? {}).map(([name, value]) => `${name}: ${value}`),
    ...(list ?? []),
  ];
  return lines.length === 0 ? null : withShownReferences(lines.join("\n"));
}

function StepDetail({
  step,
  defaults,
  playedBy,
  id,
}: StepProps & { id: string }) {
  const settings = useStepSettings(step, { defaults, playedBy });
  const session = runsInSession(step);
  const does = doesOf(step);
  const routes = routesOf(step);
  const given = givenOf(step);
  return (
    <dl id={id} className="flex flex-col gap-1">
      {does !== null && (
        <Detail label={DOES[step.kind]}>
          <LongText
            lines={6}
            className={cn(
              "whitespace-pre-wrap",
              (step.kind === "script" || step.kind === "tool") && "font-mono",
            )}
          >
            {withShownReferences(does)}
          </LongText>
        </Detail>
      )}
      {given !== null && (
        <Detail label="With">
          <span className="font-mono">{given}</span>
        </Detail>
      )}
      {step.tools.length > 0 && (
        <Detail label="Tools">
          <span className="font-mono">{step.tools.join(", ")}</span>
        </Detail>
      )}
      {session && <Detail label="Model">{settings}</Detail>}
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
  playedBy,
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
        {step.confirm && <Badge variant="caution">Asks first</Badge>}
        <StepAgent step={step} className="text-muted-foreground" />
        <span className="shrink-0 text-detail-muted">
          {STEP_KINDS[step.kind]}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded/button:rotate-90"
        />
      </Button>
      {open && (
        <div className="pt-1 pr-3 pb-3 pl-9.5">
          <StepDetail
            id={id}
            step={step}
            defaults={defaults}
            playedBy={playedBy}
          />
        </div>
      )}
    </li>
  );
}

function StepsList({ flow, playedBy }: ShownStepsProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <ol aria-label="Steps" className="flex flex-col p-2">
      {flow.steps.map((step, index) => (
        <StepRow
          key={step.id}
          step={step}
          index={index}
          defaults={flow.defaults}
          playedBy={playedBy}
          summary={summaryOf(step)}
          open={openId === step.id}
          onToggle={() => {
            setOpenId(openId === step.id ? null : step.id);
          }}
        />
      ))}
    </ol>
  );
}

function StepBox({
  step,
  picked,
  onPick,
}: {
  step: FlowStep;
  picked: boolean;
  onPick: () => void;
}) {
  return (
    <Button
      variant="graph-box"
      size="graph-node"
      data-step={step.id}
      aria-pressed={picked}
      onClick={onPick}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate font-mono text-item">
          {stepNameOf(step)}
        </span>
        <StepAgent step={step} className="ml-auto text-muted-foreground" />
      </span>
      <span className="truncate text-detail-muted">
        {STEP_KINDS[step.kind]}
      </span>
    </Button>
  );
}

function StepsGraph({
  flow: { steps, defaults },
  playedBy,
  besideList,
}: ShownStepsProps & { besideList: boolean }) {
  const id = useId();
  const area = useRef<HTMLDivElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const picked = steps.find((step) => step.id === openId) ?? null;
  const close = (): void => {
    area.current
      ?.querySelector<HTMLElement>("[data-step][aria-pressed=true]")
      ?.focus();
    setOpenId(null);
  };
  const graph = flowGraph(
    steps.map(({ id: stepId, next }) => ({
      id: stepId,
      next: next.map((edge) => ({ ...edge, taken: false })),
    })),
  );
  return (
    <div
      ref={area}
      className="flex h-full min-h-0 flex-col @xl/launch:flex-row"
    >
      <FlowGraphFrame
        graph={graph}
        focusOnShow={false}
        layout="filled"
        besideList={besideList}
      >
        {graph.nodes.map((box, index) => {
          const step = steps[index];
          return step === undefined ? null : (
            <PlacedBox key={box.id} box={box}>
              <StepBox
                step={step}
                picked={step === picked}
                onPick={() => {
                  setOpenId(step === picked ? null : step.id);
                }}
              />
            </PlacedBox>
          );
        })}
      </FlowGraphFrame>
      {picked !== null && (
        <section
          aria-label={`Step ${stepNameOf(picked)}`}
          className="flex max-h-2/5 shrink-0 flex-col gap-3 overflow-y-auto border-t py-3 pr-2 pl-3 @xl/launch:max-h-none @xl/launch:w-2/5 @xl/launch:border-t-0 @xl/launch:border-l"
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-item wrap-anywhere">
                {stepNameOf(picked)}
              </p>
              <p className="text-note-muted">{STEP_KINDS[picked.kind]}</p>
            </div>
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label="Close the step"
              onClick={close}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
          <StepDetail
            key={picked.id}
            id={id}
            step={picked}
            defaults={defaults}
            playedBy={playedBy}
          />
        </section>
      )}
    </div>
  );
}

export function FlowSteps({ flow, view, besideList = false }: FlowStepsProps) {
  const like = useStartLike(flow.id);
  const playedBy = like?.stepsAgent ?? null;
  return (
    <>
      <FlowModelNote
        flow={flow}
        played={
          like !== null && playedBy !== null
            ? { agent: playedBy, model: like.choice.model }
            : null
        }
        className="px-4 pt-3"
      />
      {view === "graph" ? (
        <StepsGraph flow={flow} playedBy={playedBy} besideList={besideList} />
      ) : (
        <StepsList flow={flow} playedBy={playedBy} />
      )}
    </>
  );
}
