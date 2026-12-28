import { expect, it } from "vitest";

import { amountText } from "~/lib/cost-format";

it.each([
  [0, "$0.00"],
  [0.001, "<$0.01"],
  [0.006, "$0.01"],
  [1217.2, "$1,217.20"],
])("writes %d dollars as %s", (usd, text) => {
  expect(amountText({ usd })).toBe(text);
});

it("never writes an unknown amount as zero", () => {
  expect(amountText({ usd: null })).toBe("Not known");
});
