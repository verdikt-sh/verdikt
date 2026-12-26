import { expect, it } from "vitest";

import { stepVariantsOf } from "~/features/reader/lib/variant-path";

const STEP = ".verdikt/runs/run-1/implement";

it("names the variants played beside a path, coloured by their rank in the choice", () => {
  const choice = [
    { label: "Terse one", rank: 1, dir: `${STEP}/terse-one` },
    { label: "careful", rank: 2, dir: `${STEP}/careful` },
    { label: "other", rank: 3, dir: ".verdikt/runs/run-1/review/other" },
    { label: "shared", rank: null, dir: null },
  ];

  expect(stepVariantsOf(`${STEP}/careful/plan.md`, choice)).toEqual([
    {
      label: "Terse one",
      slug: "terse-one",
      rank: 1,
      colour: "bg-variant-1",
    },
    { label: "careful", slug: "careful", rank: 2, colour: "bg-variant-2" },
  ]);
  expect(stepVariantsOf("src/app.ts", choice)).toEqual([]);
});
