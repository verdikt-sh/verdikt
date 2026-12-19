import { expect, it } from "vitest";

import { capitalized } from "~/lib/capitalized";

it("writes the first letter of a text in upper case", () => {
  expect(capitalized("step 2 of 8")).toBe("Step 2 of 8");
  expect(capitalized("")).toBe("");
});
