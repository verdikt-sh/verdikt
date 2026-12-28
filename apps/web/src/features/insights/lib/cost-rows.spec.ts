import type { CostReportInput, CostRow } from "@repo/sdk";
import { expect, it } from "vitest";

import {
  type CostLine,
  type CostPath,
  inputsUnder,
  inputUnder,
  linesOf,
  moveIn,
  pathId,
} from "~/features/insights/lib/cost-rows";

const INPUT: CostReportInput = {
  space: { kind: "mine" },
  timeZone: "UTC",
  range: { from: null, to: "2026-12-10T00:00:00.000Z" },
  previous: null,
  by: "flow",
  thenBy: "step",
  filters: [{ by: "model", in: ["opus"] }],
};

const SHIP: CostPath = [{ by: "flow", key: "ship" }];

const SHIP_PLAN: CostPath = [...SHIP, { by: "step", key: "plan" }];

function row(key: string | null, usd = 1): CostRow {
  return {
    key,
    name: key ?? "No flow",
    detail: null,
    amount: { usd, notKnown: [] },
    previous: null,
    top: null,
    startedAt: null,
    only: { by: "task", in: [key] },
    lastActivityAt: null,
    target: null,
  };
}

function openOf(...paths: CostPath[]) {
  return new Map(paths.map((path) => [pathId(path), path]));
}

function namesIn(lines: readonly CostLine[]): string[] {
  return lines.map((line) =>
    line.kind === "row"
      ? `${"  ".repeat(line.path.length - 1)}${line.row.name}`
      : `${line.left} more`,
  );
}

function treeOf(...paths: CostPath[]) {
  return {
    grouping: INPUT,
    rows: [row("ship", 9), row("fix", 5)],
    answers: new Map([
      [
        pathId(SHIP),
        { by: "step" as const, rows: [row("plan", 6), row(null)] },
      ],
      [
        pathId(SHIP_PLAN),
        { by: "task" as const, rows: [row("export"), row("idle", 0)] },
      ],
    ]),
    sort: null,
    open: openOf(...paths),
    whole: new Set<string>(),
  };
}

it("reads what a row holds with the filters of every row above it", () => {
  expect(inputUnder(INPUT, SHIP_PLAN)).toEqual({
    ...INPUT,
    by: "task",
    thenBy: null,
    filters: [
      { by: "model", in: ["opus"] },
      { by: "flow", in: ["ship"] },
      { by: "step", in: ["plan"] },
    ],
  });
});

it("reads nothing under a row of another grouping, nor under the last level", () => {
  expect(inputUnder({ ...INPUT, by: "skill" }, SHIP)).toBeNull();
  expect(
    inputUnder({ ...INPUT, by: "session", thenBy: null }, [
      { by: "session", key: "one" },
    ]),
  ).toBeNull();
});

it("reads an open row only while the rows above it are open", () => {
  expect(
    inputsUnder(INPUT, openOf(SHIP, SHIP_PLAN)).map(({ input }) => input.by),
  ).toEqual(["step", "task"]);
  expect(inputsUnder(INPUT, openOf(SHIP_PLAN))).toEqual([]);
});

it("puts what a row holds right under it, without what cost nothing", () => {
  expect(namesIn(linesOf(treeOf()))).toEqual(["ship", "fix"]);
  expect(namesIn(linesOf(treeOf(SHIP, SHIP_PLAN)))).toEqual([
    "ship",
    "  plan",
    "    export",
    "  No flow",
    "fix",
  ]);
});

it("shows a level fifty rows at a time, until it is asked for whole", () => {
  const rows = Array.from({ length: 60 }, (_, at) => row(`flow ${at}`));
  const tree = { ...treeOf(), rows };
  const more = linesOf(tree).at(-1);

  expect(more).toMatchObject({ kind: "more", left: 10 });
  expect(linesOf({ ...tree, whole: new Set([more?.id ?? ""]) })).toHaveLength(
    60,
  );
});

it.each([
  ["ArrowDown", SHIP, { focus: pathId(SHIP_PLAN) }],
  ["ArrowUp", SHIP_PLAN, { focus: pathId(SHIP) }],
  ["ArrowUp", SHIP, null],
  ["End", SHIP, { focus: pathId([{ by: "flow", key: "fix" }]) }],
  ["Home", SHIP_PLAN, { focus: pathId(SHIP) }],
  ["ArrowRight", SHIP, { focus: pathId(SHIP_PLAN) }],
  ["ArrowRight", SHIP_PLAN, { toggle: SHIP_PLAN }],
  ["ArrowLeft", SHIP_PLAN, { focus: pathId(SHIP) }],
  ["ArrowLeft", SHIP, { toggle: SHIP }],
  ["a", SHIP, null],
])("%s from %j goes to %j", (key, path, move) => {
  expect(moveIn(linesOf(treeOf(SHIP)), { id: pathId(path), key })).toEqual(
    move,
  );
});
