import { describe, expect, it } from "vitest";

import { taskTitleOf } from "./task-title.js";

describe("taskTitleOf", () => {
  it("is the first line of the prompt that is not blank, trimmed", () => {
    expect(taskTitleOf("\n  \n  Fix the login  \nthen the logout")).toBe(
      "Fix the login",
    );
  });

  it("cuts at the last whole word within 120 characters, and says so", () => {
    const words = `Write a flow that ${"reads each file, ".repeat(8)}`;

    const title = taskTitleOf(words);

    expect(title).toBe(
      "Write a flow that reads each file, reads each file, reads each file, reads each file, reads each file, reads each file…",
    );
    expect(Array.from(title).length).toBeLessThanOrEqual(120);
  });

  it("cuts one long word where the length ends, without splitting a character", () => {
    expect(taskTitleOf("é".repeat(130))).toBe(`${"é".repeat(119)}…`);
    expect(taskTitleOf(`${"a".repeat(119)} b`)).toBe(`${"a".repeat(119)}…`);
    expect(taskTitleOf("😀".repeat(121))).toBe(`${"😀".repeat(119)}…`);
  });

  it("is empty for a blank prompt", () => {
    expect(taskTitleOf(" \n\t")).toBe("");
  });
});
