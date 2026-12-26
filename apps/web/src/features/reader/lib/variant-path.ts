import { variantPathOf } from "@repo/sdk/variant-path";

import { type VariantColour, variantColoursOf } from "~/lib/variant-colour";

export type StepVariant = {
  label: string;
  slug: string;
  rank: number | null;
  colour: VariantColour;
};

export function stepVariantsOf(
  path: string,
  variants: readonly {
    label: string;
    rank: number | null;
    dir: string | null;
  }[],
): StepVariant[] {
  const step = variantPathOf(path)?.step ?? null;
  const places = variants.flatMap(({ label, rank, dir }) => {
    const place = dir === null ? null : variantPathOf(`${dir}/`);
    return place === null || place.step !== step
      ? []
      : [{ label, slug: place.slug, rank }];
  });
  const colours = variantColoursOf(places);
  return places.flatMap((place, index) => {
    const colour = colours[index];
    return colour === undefined ? [] : [{ ...place, colour }];
  });
}
