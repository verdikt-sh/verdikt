import { lineCount } from "@repo/core/libs/text/line-count";
import { expect, it } from "vitest";

it("counts the lines of a text, a last newline ending a line rather than opening one", () => {
  expect(lineCount("")).toBe(0);
  expect(lineCount("one")).toBe(1);
  expect(lineCount("one\ntwo\n")).toBe(2);
  expect(lineCount("one\n\nthree")).toBe(3);
});
