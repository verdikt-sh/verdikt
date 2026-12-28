import { describe, expect, it } from "vitest";

import { openTerminalInputSchema } from "./terminal.contract.js";

const OPEN = {
  terminalId: "01890a5d-ac96-774b-bcce-b302099a8057",
  program: "shell",
  cols: 80,
  rows: 24,
  taskId: null,
};

describe("openTerminalInputSchema", () => {
  it("takes an absolute cwd, or none", () => {
    for (const cwd of ["/", "/Users/me/repo", null]) {
      expect(openTerminalInputSchema.parse({ ...OPEN, cwd }).cwd).toBe(cwd);
    }
  });

  it("refuses a cwd that is relative or empty", () => {
    for (const cwd of ["", "repo", "./repo", "~/repo"]) {
      expect(openTerminalInputSchema.safeParse({ ...OPEN, cwd }).success).toBe(
        false,
      );
    }
  });

  it("opens a session by its id alone, and opens none when no id is given", () => {
    const sessionId = "01890a5d-ac96-774b-bcce-b302099a8058";

    expect(
      openTerminalInputSchema.parse({
        ...OPEN,
        program: "agent",
        cwd: null,
        sessionId,
      }).sessionId,
    ).toBe(sessionId);
    expect(
      openTerminalInputSchema.parse({ ...OPEN, cwd: null }).sessionId,
    ).toBeNull();
    expect(
      openTerminalInputSchema.safeParse({
        ...OPEN,
        cwd: null,
        sessionId: "first",
      }).success,
    ).toBe(false);
  });
});
