import { expect, it } from "vitest";

import { validateNewTaskSearch } from "~/lib/new-task-search";

type RawSearch = Parameters<typeof validateNewTaskSearch>[0];

it("opens the choice unless the address names a flow", () => {
  expect(validateNewTaskSearch({} as RawSearch)).toEqual({
    flow: "",
    pick: "",
  });
  expect(
    validateNewTaskSearch({
      flow: "project:/r:ship",
      pick: 3,
    } as unknown as RawSearch),
  ).toEqual({ flow: "project:/r:ship", pick: "" });
});
