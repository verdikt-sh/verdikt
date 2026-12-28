import { expect, it } from "vitest";

import { validateNewTaskSearch } from "~/lib/new-task-search";

type RawSearch = Parameters<typeof validateNewTaskSearch>[0];

it("opens the choice unless the address names a flow", () => {
  expect(validateNewTaskSearch({} as RawSearch)).toEqual({
    flow: "",
    pick: "",
    from: "base",
    repo: "",
    like: "",
  });
  expect(
    validateNewTaskSearch({
      flow: "project:/r:ship",
      pick: 3,
      repo: "0190a4c0",
    } as unknown as RawSearch),
  ).toEqual({
    flow: "project:/r:ship",
    pick: "",
    from: "base",
    repo: "0190a4c0",
    like: "",
  });
});

it("runs a flow's local copy only when the address asks for it", () => {
  expect(
    validateNewTaskSearch({ flow: "f", from: "local" } as RawSearch).from,
  ).toBe("local");
  expect(
    validateNewTaskSearch({
      flow: "f",
      from: "elsewhere",
    } as unknown as RawSearch).from,
  ).toBe("base");
});
