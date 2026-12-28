import { expect, it } from "vitest";

import { isPathHeading } from "./change-card.js";

it("reads a heading as a path when its text is one", () => {
  expect(isPathHeading("src/api/public/router.ts")).toBe(true);
  expect(isPathHeading("package.json")).toBe(true);
  expect(isPathHeading("A fixed window per token")).toBe(false);
  expect(isPathHeading("src/api/public/")).toBe(false);
});
