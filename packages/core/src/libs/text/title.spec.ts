import { titleOf } from "@repo/core/libs/text/title";
import { describe, expect, it } from "vitest";

const LONG = "tell the reviewer about every risk, ".repeat(5);

describe("titleOf", () => {
  it("is the first line that is not blank, without the spaces around it", () => {
    expect(titleOf("\n  Fix the login  \nSee the logs")).toBe("Fix the login");
  });

  it("stops at the end of a word and says it was cut", () => {
    expect(titleOf(LONG)).toBe(
      "tell the reviewer about every risk, tell the reviewer about every risk, tell the reviewer about every risk, tell the…",
    );
  });

  it("keeps room for what follows it", () => {
    expect(titleOf(LONG, 60)).toBe(
      "tell the reviewer about every risk, tell the reviewer about…",
    );
  });

  it("cuts a word that fills the whole title", () => {
    expect(titleOf("x".repeat(130))).toBe(`${"x".repeat(119)}…`);
  });
});
