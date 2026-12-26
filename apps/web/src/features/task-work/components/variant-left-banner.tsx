import type { StepTarget } from "@repo/sdk";

import { useTaskRuns } from "~/api/flow.queries";
import { useVariantStep } from "~/api/variant.queries";
import { VariantDot } from "~/components/variant-dot";
import { VariantProduced } from "~/features/task-work/components/variant-produced";
import { leftVariantAt } from "~/lib/left-variants";
import { messageText } from "~/lib/message-text";
import { variantDotOf } from "~/lib/step-variants";
import { stepOfVariants } from "~/lib/variant-step";

type VariantLeftBannerProps = { taskId: string; target: StepTarget };

export function VariantLeftBanner({ taskId, target }: VariantLeftBannerProps) {
  const left = leftVariantAt(useTaskRuns([taskId]), target);
  const step = left === null ? null : stepOfVariants([left.variant]);
  const read = useVariantStep(step === null ? null : { taskId, step });
  if (left === null) {
    return null;
  }
  const { label, dir } = left.variant;
  const colour = variantDotOf(left.variant);
  return (
    <section
      aria-label="Variant not kept"
      className="flex min-h-header-row shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-1.5 text-row"
    >
      <span className="flex min-w-0 flex-auto items-center gap-2.5">
        {colour === null ? null : <VariantDot colour={colour} />}
        <span className="min-w-0 wrap-anywhere">
          <span className="font-medium">
            {messageText("FLOW_STEP.VARIANT_LEFT", { variant: label })}
          </span>{" "}
          <span className="pl-1.5 text-muted-foreground">
            {messageText("FLOW_STEP.WORKTREE_HOLDS", { kept: left.kept })}
          </span>
        </span>
      </span>
      {dir === null ? null : (
        <span className="ml-auto">
          <VariantProduced
            label={label}
            dir={dir}
            read={read}
            saysNothing={false}
          />
        </span>
      )}
    </section>
  );
}
