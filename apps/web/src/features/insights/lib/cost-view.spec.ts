import { expect, it } from "vitest";

import {
  costSearchOf,
  costViewOf,
  FIRST_GROUPING,
} from "~/features/insights/lib/cost-view";

function viewOf(
  search: Parameters<typeof costViewOf>[0],
  shows = { members: true, organisations: true },
) {
  return costViewOf(search, { kept: FIRST_GROUPING, shows });
}

it("opens on the tasks of this month", () => {
  expect(viewOf({})).toEqual({
    by: "task",
    thenBy: null,
    date: { date: "this-month" },
    where: [],
    sort: null,
  });
});

it("ignores an address it does not understand", () => {
  expect(viewOf({ by: "colour", thenBy: "step", sort: "size" })).toEqual(
    viewOf({}),
  );
});

it("never groups twice by the same thing", () => {
  expect(viewOf({ by: "flow", thenBy: "flow" })).toMatchObject({
    by: "flow",
    thenBy: null,
  });
});

it("never groups by member for someone who sees only their own work", () => {
  expect(
    viewOf(
      { by: "flow", thenBy: "member" },
      { members: false, organisations: true },
    ),
  ).toMatchObject({ by: "flow", thenBy: null });
});

it("groups by organization in the personal space only", () => {
  expect(viewOf({ by: "organisation" })).toMatchObject({ by: "organisation" });
  expect(
    viewOf({ by: "organisation" }, { members: true, organisations: false }),
  ).toMatchObject({ by: "task" });
});

it("reads back what it wrote in the address", () => {
  const grouping = { by: "flow", thenBy: "step" } as const;
  const sort = { column: "name", dir: "asc" } as const;
  expect(viewOf(costSearchOf({ ...grouping, sort }))).toMatchObject({
    ...grouping,
    sort,
  });
  expect(costSearchOf({ by: "flow", thenBy: null })).toEqual({
    by: "flow",
    thenBy: undefined,
  });
});

it("reads the dates of the address, and only real ones", () => {
  expect(viewOf({ date: "7d" }).date).toEqual({ date: "7d" });
  expect(viewOf({ date: "someday" }).date).toEqual({ date: "this-month" });
  expect(
    viewOf({ date: "custom", from: "2026-12-01", to: "2026-02-31" }).date,
  ).toEqual({ date: "custom", from: "2026-12-01", to: undefined });
  expect(viewOf({ date: "custom", from: "soon" }).date).toEqual({
    date: "this-month",
  });
});

it("keeps the filters it offers, and drops the others", () => {
  const where = [
    { by: "member", in: ["someone"] },
    { by: "flow", in: ["ship", null] },
    { by: "colour", in: ["blue"] },
  ];
  expect(viewOf({ where }).where).toEqual(where.slice(0, 2));
  expect(
    viewOf({ where }, { members: false, organisations: false }).where,
  ).toEqual([{ by: "flow", in: ["ship", null] }]);
  expect(costSearchOf({ where: [] })).toEqual({ where: undefined });
});

it("groups and filters by a label, whatever its key", () => {
  expect(
    viewOf({ by: "label:client", where: [{ by: "label:x", in: [""] }] }),
  ).toMatchObject({
    by: "label:client",
    where: [{ by: "label:x", in: [""] }],
  });
  expect(viewOf({ by: "label:" }).by).toBe("task");
});
