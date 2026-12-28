import type { RunnersOf } from "@repo/host/command/command-plan";
import { VariantChangesRunner } from "@repo/host/command/runners/variant/variant-changes.runner";
import { VariantDiffRunner } from "@repo/host/command/runners/variant/variant-diff.runner";

export const variantRunners: RunnersOf<"variant"> = {
  "variant changes": new VariantChangesRunner(),
  "variant diff": new VariantDiffRunner(),
};
