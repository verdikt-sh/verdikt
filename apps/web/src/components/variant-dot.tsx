import { cn } from "~/lib/cn";
import type { VariantColour } from "~/lib/variant-colour";

export function VariantDot({ colour }: { colour: VariantColour }) {
  return (
    <span
      aria-hidden="true"
      data-slot="variant-dot"
      className={cn("size-2 shrink-0 rounded-full", colour)}
    />
  );
}
