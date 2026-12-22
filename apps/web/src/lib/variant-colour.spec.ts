import { expect, it } from "vitest";

import { variantColourOf, variantColoursOf } from "~/lib/variant-colour";

it("gives each of the first six ranks its own colour, then starts again", () => {
  expect([1, 2, 3, 4, 5, 6, 7, 8].map(variantColourOf)).toEqual([
    "bg-variant-1",
    "bg-variant-2",
    "bg-variant-3",
    "bg-variant-4",
    "bg-variant-5",
    "bg-variant-6",
    "bg-variant-1",
    "bg-variant-2",
  ]);
});

it("colours ranked variants by their rank, and unranked ones by their order in the file", () => {
  expect(variantColoursOf([{ rank: 2 }, { rank: 1 }, { rank: 3 }])).toEqual([
    "bg-variant-2",
    "bg-variant-1",
    "bg-variant-3",
  ]);
  expect(variantColoursOf([{ rank: null }, { rank: null }])).toEqual([
    "bg-variant-1",
    "bg-variant-2",
  ]);
});
