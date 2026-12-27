import {
  WRITTEN_WITH_MAX,
  writtenWithOf,
} from "@repo/core/libs/text/written-with";
import { describe, expect, it } from "vitest";

describe("writtenWithOf", () => {
  it("keeps the name of an AI", () => {
    expect(writtenWithOf("Claude")).toBe("Claude");
  });

  it("strips control, hidden and direction characters, and cuts what is too long", () => {
    expect(writtenWithOf("Cla\u001B[31m\u202Eude\n")).toBe("Cla[31mude");
    expect(writtenWithOf("x".repeat(100))).toHaveLength(WRITTEN_WITH_MAX);
  });

  it("is unknown when nothing is left", () => {
    expect(writtenWithOf(null)).toBeNull();
    expect(writtenWithOf(undefined)).toBeNull();
    expect(writtenWithOf(" \u0000 ")).toBeNull();
  });
});
