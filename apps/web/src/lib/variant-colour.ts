export type VariantColour = `bg-variant-${1 | 2 | 3 | 4 | 5 | 6}`;

const COLOURS = [
  "bg-variant-1",
  "bg-variant-2",
  "bg-variant-3",
  "bg-variant-4",
  "bg-variant-5",
  "bg-variant-6",
] as const satisfies readonly VariantColour[];

export function variantColourOf(rank: number): VariantColour {
  return COLOURS[(rank - 1) % COLOURS.length] ?? COLOURS[0];
}

export function variantColoursOf(
  variants: readonly { rank: number | null }[],
): VariantColour[] {
  return variants.map((variant, index) =>
    variantColourOf(variant.rank ?? index + 1),
  );
}
