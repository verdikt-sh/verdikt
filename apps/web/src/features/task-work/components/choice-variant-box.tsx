import { variantPathOf } from "@repo/sdk/variant-path";
import { FileDiff } from "lucide-react";

import type { ChoiceVariant, useVariantStep } from "~/api/variant.queries";
import { ChangeCounts } from "~/components/change-counts";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Label } from "~/components/ui/label";
import { Progress } from "~/components/ui/progress";
import { RadioGroupItem } from "~/components/ui/radio-group";
import { VariantDot } from "~/components/variant-dot";
import { DocumentButtons } from "~/features/task-work/components/document-buttons";
import { useShowInReader } from "~/hooks/use-show-in-reader";
import { agentLabel } from "~/lib/agent";
import { cn } from "~/lib/cn";
import { STEP } from "~/lib/flow-node";
import { STEP_KINDS } from "~/lib/flow-step";
import {
  formatChange,
  formatCount,
  formatCounted,
  formatDuration,
  formatScore,
  type Noun,
} from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { failureClass, statusLook } from "~/lib/run-status";
import type { VariantColour } from "~/lib/variant-colour";
import { producedSomething, shownDocumentsOf } from "~/lib/variant-documents";

type StepRead = ReturnType<typeof useVariantStep>;

const SHOWN_DOCUMENTS = 3;

const FILE: Noun = { one: "file", other: "files" };

const RULED_OUT = {
  failed: "FLOW_STEP.VARIANT_FAILED",
  skipped: "FLOW_STEP.VARIANT_SKIPPED",
} as const satisfies Record<NonNullable<ChoiceVariant["ruledOut"]>, string>;

function playerOf({ flow, stepCount, agent, kind }: ChoiceVariant): string {
  if (flow !== null) {
    const { text } = messageOf("FLOW_STEP.SUB_FLOW", { flow });
    return stepCount === null
      ? text
      : `${text} · ${formatCounted(stepCount, STEP)}`;
  }
  return agent === null ? STEP_KINDS[kind] : agentLabel(agent);
}

function playedOf(variant: ChoiceVariant, budgetReached: boolean): string {
  const player = playerOf(variant);
  if (budgetReached) {
    return `${player} · ${messageOf("FLOW_STEP.BUDGET_REACHED").text}`;
  }
  return variant.durationMs === null
    ? player
    : `${player} · ${formatDuration(variant.durationMs)}`;
}

function ruledOutClass(
  ruledOut: NonNullable<ChoiceVariant["ruledOut"]>,
): string {
  const failure = failureClass(statusLook(ruledOut));
  return failure ?? "text-detail-muted";
}

function filledOf(score: number): number {
  return Math.round(Math.min(Math.max(score, 0), 1) * 100);
}

function Produced({
  label,
  dir,
  read,
}: {
  label: string;
  dir: string;
  read: StepRead;
}) {
  const show = useShowInReader();
  if (read.failed) {
    return (
      <span className="text-detail-muted">
        {messageOf("READER.VARIANT_NOT_READ", { variant: label }).text}
      </span>
    );
  }
  if (read.data === null) return null;
  const slug = variantPathOf(`${dir}/`)?.slug;
  const changes = read.data.variants.find((one) => one.slug === slug);
  if (changes === undefined || !producedSomething(changes)) {
    return read.data.fromStart ? (
      <span className="text-detail-muted">Changed nothing</span>
    ) : null;
  }
  const { files, added, removed } = changes;
  const documents = shownDocumentsOf(changes.artifacts);
  const count = formatCounted(files.length, FILE);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {files.length > 0 && (
        <Button
          size="xs"
          variant="outline"
          aria-label={`Changes of ${label}, ${count} ${formatChange(added)} ${formatChange(-removed)}`}
          className="relative"
          onClick={() => {
            show({ path: `${dir}/` });
          }}
        >
          <FileDiff aria-hidden="true" />
          {`${count} `}
          <ChangeCounts added={added} removed={removed} />
        </Button>
      )}
      <DocumentButtons
        documents={documents}
        of={label}
        atMost={SHOWN_DOCUMENTS}
      />
    </span>
  );
}

function Score({ label, score }: { label: string; score: number }) {
  return (
    <span className="flex items-center gap-2">
      <Progress value={filledOf(score)} aria-label={`Score of ${label}`} />
      <span className="text-detail-muted tabular-nums">
        {formatScore(score)}
      </span>
    </span>
  );
}

export function ChoiceVariantBox({
  variant,
  read,
  look: { colour, suggested, budgetReached },
}: {
  variant: ChoiceVariant;
  read: StepRead;
  look: {
    colour: VariantColour | null;
    suggested: boolean;
    budgetReached: boolean;
  };
}) {
  const { label, rank, score, why, dir, ruledOut } = variant;
  const id = `variant-${label}`;
  return (
    <div
      role="group"
      aria-label={`Variant ${label}`}
      className={cn(
        "relative flex items-start gap-3 rounded-lg border p-3 select-none has-data-[state=checked]:border-ring has-data-[state=checked]:bg-muted/40",
        ruledOut === null && "hover:bg-muted/60",
      )}
    >
      <RadioGroupItem
        id={id}
        value={label}
        disabled={ruledOut !== null}
        aria-label={label}
        variant="stretched"
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex flex-wrap items-center gap-x-2">
          {colour === null ? null : <VariantDot colour={colour} />}
          <Label
            htmlFor={id}
            variant="choice"
            className="min-w-0 wrap-anywhere"
          >
            {rank === null ? label : `#${formatCount(rank)} ${label}`}
          </Label>
          {suggested ? <Badge variant="tag">suggested</Badge> : null}
          {ruledOut === null ? null : (
            <span className={ruledOutClass(ruledOut)}>
              {messageOf(RULED_OUT[ruledOut]).text}
            </span>
          )}
          <span className="ml-auto text-detail-muted tabular-nums">
            {playedOf(variant, budgetReached)}
          </span>
        </span>
        {score === null ? null : <Score label={label} score={score} />}
        {why.map((line) => (
          <span key={line} className="wrap-anywhere text-muted-foreground">
            {line}
          </span>
        ))}
        {dir === null ? null : <Produced label={label} dir={dir} read={read} />}
      </div>
    </div>
  );
}
