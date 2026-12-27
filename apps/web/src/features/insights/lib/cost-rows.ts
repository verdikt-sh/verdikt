import type {
  CostDimension,
  CostFilter,
  CostReportInput,
  CostRow,
  CostTarget,
} from "@repo/sdk";

import { levelsOf, withFilter } from "~/features/insights/lib/dimensions";
import {
  type CostSort,
  sortedRows,
  sortOf,
} from "~/features/insights/lib/sort-rows";

type CostStep = { by: CostDimension; key: string | null };

export type CostPath = readonly CostStep[];

export type OpenPaths = ReadonlyMap<string, CostPath>;

export type AnsweredRows = { by: CostDimension; rows: readonly CostRow[] };

export type CostRowLine = {
  kind: "row";
  id: string;
  path: CostPath;
  by: CostDimension;
  row: CostRow;
  place: CostTarget | null;
  open: boolean | null;
};

type CostMoreLine = {
  kind: "more";
  id: string;
  left: number;
};

export type CostLine = CostRowLine | CostMoreLine;

type Grouping = Pick<CostReportInput, "by" | "thenBy">;

type Tree = {
  grouping: Grouping;
  rows: readonly CostRow[];
  answers: ReadonlyMap<string, AnsweredRows>;
  sort: CostSort | null;
  open: OpenPaths;
  whole: ReadonlySet<string>;
};

type CostMove = { focus: string } | { toggle: CostPath };

const SHOWN_AT_MOST = 50;

const PLACES: readonly CostDimension[] = ["task", "session", "work"];

export function pathId(path: CostPath): string {
  return JSON.stringify(path.map(({ by, key }) => [by, key]));
}

export function inputUnder(
  input: CostReportInput,
  path: CostPath,
): CostReportInput | null {
  const levels = levelsOf(input);
  const by = levels[path.length];
  if (
    by === undefined ||
    path.some((step, depth) => step.by !== levels[depth])
  ) {
    return null;
  }
  return {
    ...input,
    by,
    thenBy: null,
    filters: path.reduce<CostFilter[]>(
      (filters, step) => withFilter(filters, { by: step.by, in: [step.key] }),
      input.filters,
    ),
  };
}

export function inputsUnder(
  input: CostReportInput,
  open: OpenPaths,
): { id: string; input: CostReportInput }[] {
  return [...open].flatMap(([id, path]) => {
    const isSeen = path.every((_step, depth) =>
      open.has(pathId(path.slice(0, depth + 1))),
    );
    const under = isSeen ? inputUnder(input, path) : null;
    return under === null ? [] : [{ id, input: under }];
  });
}

function linesUnder(
  tree: Tree,
  {
    above,
    answer: { by, rows },
    within,
  }: { above: CostPath; answer: AnsweredRows; within: CostTarget | null },
): CostLine[] {
  const spent = PLACES.includes(by)
    ? rows.filter(({ amount }) => amount.usd !== 0)
    : rows;
  const chosen = by === "work" ? null : tree.sort;
  const sorted = sortedRows(spent, { by, sort: sortOf(by, chosen) });
  const id = `${pathId(above)}${by}`;
  const shown = tree.whole.has(id) ? sorted : sorted.slice(0, SHOWN_AT_MOST);
  const isLast = levelsOf(tree.grouping).length <= above.length + 1;
  const lines = shown.flatMap((row): CostLine[] => {
    const path = [...above, { by, key: row.key }];
    const at = pathId(path);
    const place = row.target ?? within;
    const open = tree.open.has(at);
    const answer = open && !isLast ? tree.answers.get(at) : undefined;
    return [
      {
        kind: "row",
        id: at,
        path,
        by,
        row,
        place: (place?.opens ?? null) === null ? null : place,
        open: isLast ? null : open,
      },
      ...(answer === undefined
        ? []
        : linesUnder(tree, { above: path, answer, within: place })),
    ];
  });
  const left = sorted.length - shown.length;
  return left === 0 ? lines : [...lines, { kind: "more", id, left }];
}

export function linesOf(tree: Tree): CostLine[] {
  return linesUnder(tree, {
    above: [],
    answer: { by: tree.grouping.by, rows: tree.rows },
    within: null,
  });
}

function focusOn(line: CostRowLine | undefined): CostMove | null {
  return line === undefined ? null : { focus: line.id };
}

export function moveIn(
  lines: readonly CostLine[],
  { id, key }: { id: string; key: string },
): CostMove | null {
  const rows = lines.filter((line) => line.kind === "row");
  const at = rows.findIndex((line) => line.id === id);
  const line = rows[at];
  if (line === undefined) {
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return focusOn(rows[at + 1]);
    case "ArrowUp":
      return focusOn(rows[at - 1]);
    case "Home":
      return focusOn(rows[0]);
    case "End":
      return focusOn(rows.at(-1));
    case "ArrowRight":
      return line.open === false
        ? { toggle: line.path }
        : line.open === true
          ? focusOn(rows[at + 1])
          : null;
    case "ArrowLeft": {
      const parent = pathId(line.path.slice(0, -1));
      return line.open === true
        ? { toggle: line.path }
        : focusOn(rows.find((row) => row.id === parent));
    }
    default:
      return null;
  }
}
