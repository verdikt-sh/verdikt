import { gestureOf } from "@repo/cli/session-gesture";
import { describe, expect, it } from "vitest";

describe("gestureOf", () => {
  it("hands over what only the session's own command records, without the options every command takes", () => {
    expect(gestureOf(["output", "a=b", "--json", "c=d"])).toEqual([
      "output",
      "a=b",
      "c=d",
    ]);
    expect(
      gestureOf([
        "flow",
        "answer",
        "--ask",
        "1",
        "--timeout",
        "5s",
        "--note",
        "--json",
      ]),
    ).toEqual(["flow", "answer", "--ask", "1", "--note", "--json"]);
  });

  it("leaves every other command to the door", () => {
    for (const argv of [
      ["friction", "slow"],
      ["diagnostics"],
      ["flow", "check", "x"],
      [],
    ]) {
      expect(gestureOf(argv)).toBeNull();
    }
  });
});
