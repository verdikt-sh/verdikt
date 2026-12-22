import { variantPathOf } from "@repo/sdk/variant-path";

import { type VariantColour, variantColoursOf } from "~/lib/variant-colour";

export type StepVariant = {
  label: string;
  slug: string;
  rank: number | null;
  colour: VariantColour;
};

export function comparedOf(
  path: string,
  compare: string | null,
): string | null {
  return variantPathOf(path) === null ? null : compare;
}

export function stepVariantsOf(
  path: string,
  variants: readonly {
    label: string;
    rank: number | null;
    dir: string | null;
  }[],
): StepVariant[] {
  const step = variantPathOf(path)?.step ?? null;
  const colours = variantColoursOf(variants);
  return variants.flatMap((variant, index) => {
    const place =
      variant.dir === null ? null : variantPathOf(`${variant.dir}/`);
    const colour = colours[index];
    return place === null || place.step !== step || colour === undefined
      ? []
      : [
          {
            label: variant.label,
            slug: place.slug,
            rank: variant.rank,
            colour,
          },
        ];
  });
}
