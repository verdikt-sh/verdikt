import { expect, it } from "vitest";

import { tableShape } from "~/features/reader/lib/markdown/conventions";

it("shapes a table by its headers", () => {
  expect(tableShape(["a", "b", "c", "d", "e", "f"])).toEqual({
    wide: true,
    beforeAfter: false,
  });
  expect(tableShape([" Before ", "After"])).toEqual({
    wide: false,
    beforeAfter: true,
  });
  expect(tableShape(["after"])).toEqual({ wide: false, beforeAfter: false });
  expect(tableShape([])).toEqual({ wide: false, beforeAfter: false });
});
