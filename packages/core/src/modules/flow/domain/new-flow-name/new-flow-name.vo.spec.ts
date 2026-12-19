import { NewFlowNameVO } from "@repo/core/modules/flow/domain/new-flow-name/new-flow-name.vo";
import { describe, expect, it } from "vitest";

describe("NewFlowNameVO", () => {
  it("takes a name of letters, digits, dots, dashes and underscores, as its file name", () => {
    expect(new NewFlowNameVO({ name: "release-notes" }).file()).toBe(
      "release-notes.yaml",
    );
    expect(new NewFlowNameVO({ name: "ship_2.fast" }).isValid()).toBe(true);
  });

  it("refuses an empty name, a space, a slash, a colon, a leading dot or dash, and a name too long", () => {
    for (const name of [
      "",
      "release notes",
      "a/b",
      "acme:ship",
      ".hidden",
      "-ship",
      "x".repeat(65),
    ]) {
      expect({ name, valid: new NewFlowNameVO({ name }).isValid() }).toEqual({
        name,
        valid: false,
      });
    }
  });
});
