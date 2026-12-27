import { expect, it } from "vitest";

import { onlyThis } from "~/features/insights/lib/only-this";

const TODAY = "2026-12-26";

it("leaves the other filters, and groups by what was clicked", () => {
  expect(onlyThis({ by: "skill", in: ["review"] }, TODAY)).toEqual({
    view: {
      by: "skill",
      thenBy: null,
      sort: null,
      where: [{ by: "skill", in: ["review"] }],
    },
    open: [{ by: "skill", key: "review" }],
  });
  expect(onlyThis({ by: "flow", in: [null] }, TODAY).view).toMatchObject({
    by: "flow",
    where: [{ by: "flow", in: [null] }],
  });
});

it("shows the sessions of a task", () => {
  expect(onlyThis({ by: "task", in: ["one"] }, TODAY).view).toMatchObject({
    by: "session",
    where: [{ by: "task", in: ["one"] }],
  });
});

it("chooses a day in the date", () => {
  expect(onlyThis({ by: "day", in: ["2026-12-14"] }, TODAY).view).toMatchObject(
    {
      by: "day",
      where: [],
      date: { date: "custom", from: "2026-12-14", to: "2026-12-14" },
    },
  );
});
