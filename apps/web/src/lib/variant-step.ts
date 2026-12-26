import { variantPathOf } from "@repo/sdk/variant-path";

export function stepOfVariants(
  variants: readonly { dir: string | null }[],
): string | null {
  const dir = variants.find((variant) => variant.dir !== null)?.dir ?? "";
  return variantPathOf(`${dir}/`)?.step ?? null;
}
