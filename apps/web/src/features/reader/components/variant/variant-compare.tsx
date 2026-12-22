import { variantPathOf, withVariant } from "@repo/sdk/variant-path";

import { useStepVariants, useVariantCompare } from "~/api/variant.queries";
import { ScriptLines } from "~/components/script-lines";
import { Button } from "~/components/ui/button";
import { VariantDot } from "~/components/variant-dot";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import { diffSideOf, differsOf } from "~/features/reader/lib/diff-side";
import { fileName } from "~/features/reader/lib/file-path";
import {
  type StepVariant,
  stepVariantsOf,
} from "~/features/reader/lib/variant-path";
import { MESSAGES } from "~/lib/messages";

type Side = { label: string; variant: StepVariant | null };

function sideOf(variants: readonly StepVariant[], slug: string): Side {
  const variant = variants.find((candidate) => candidate.slug === slug) ?? null;
  return { label: variant?.label ?? slug, variant };
}

function SideName({ side }: { side: Side }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-foreground">
      {side.variant !== null && <VariantDot colour={side.variant.colour} />}
      {side.label}
    </span>
  );
}

export function VariantCompare({
  taskId,
  path,
  other,
  onStop,
}: {
  taskId: string;
  path: string;
  other: string;
  onStop: () => void;
}) {
  const right = withVariant(path, other) ?? path;
  const compared = useVariantCompare({ taskId, left: path, right });
  const variants = stepVariantsOf(path, useStepVariants(taskId));
  const left = sideOf(variants, variantPathOf(path)?.slug ?? path);
  const shown = sideOf(variants, other);
  const name = fileName(path);
  if (compared.failed) {
    return (
      <p className="px-4 py-3 text-row-muted">
        {MESSAGES["FILES.NOT_LOADED"].text}
      </p>
    );
  }
  if (compared.loading) return <div className="min-h-0 flex-1" />;
  if (compared.data === null) {
    return <FileNotShown name={name} why="READER.CANNOT_SHOW" />;
  }
  return (
    <section
      aria-label={`Compare ${left.label} and ${shown.label}`}
      className="flex min-h-0 flex-1 flex-col gap-2 px-4 py-3"
    >
      <div className="flex min-w-0 items-center gap-2 text-row-muted">
        <span className="truncate font-mono">{name}</span>
        <SideName side={left} />
        <span>vs</span>
        <SideName side={shown} />
        <span className="shrink-0 tabular-nums">
          {differsOf(compared.data)}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={onStop}
        >
          Stop comparing
        </Button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2">
        <ScriptLines
          label={`${name} · ${left.label}`}
          content=""
          diff={diffSideOf(compared.data, "removed")}
        />
        <ScriptLines
          label={`${name} · ${shown.label}`}
          content=""
          diff={diffSideOf(compared.data, "added")}
        />
      </div>
    </section>
  );
}
