import type { CostRow } from "@repo/sdk";
import { expect, it } from "vitest";

import { sortedRows } from "~/features/insights/lib/sort-rows";

function row(key: string | null, usd: number | null): CostRow {
  return {
    key,
    name: key ?? "No client",
    detail: null,
    amount: { usd, notKnown: [] },
    previous: null,
    top: null,
    startedAt: null,
    only: { by: "task", in: [null] },
    lastActivityAt: null,
    target: null,
  };
}

const ROWS = [
  row(null, 90),
  row("nova", 5),
  row("acme", null),
  row("orbit", 7),
];

it("puts the costliest first, then what is not known, then what has no value", () => {
  const sorted = sortedRows(ROWS, {
    by: "skill",
    sort: { column: "amount", dir: "desc" },
  });
  expect(sorted.map(({ key }) => key)).toEqual(["orbit", "nova", "acme", null]);
});

it("keeps what has no value last the other way round", () => {
  const sorted = sortedRows(ROWS, {
    by: "skill",
    sort: { column: "amount", dir: "asc" },
  });
  expect(sorted.map(({ key }) => key)).toEqual(["nova", "orbit", "acme", null]);
});
