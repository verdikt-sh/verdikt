import { closestWord } from "@repo/core/libs/spelling/closest-word";
import { describe, expect, it } from "vitest";

describe("closestWord", () => {
  it("gives the known word at most two edits away, the closest first", () => {
    expect(closestWord("sesion", ["seed", "session", "sessions"])).toBe(
      "session",
    );
  });

  it("gives nothing when every known word is more than two edits away", () => {
    expect(closestWord("timeout", ["session", "then"])).toBeNull();
  });
});
