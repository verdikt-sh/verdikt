import {
  ToolGateDomainService,
  type ToolGateState,
} from "@repo/core/modules/tool/domain/services/tool-gate/tool-gate.domain-service";
import { describe, expect, it } from "vitest";

const gate = new ToolGateDomainService();

function state(
  secrets: Partial<ToolGateState["secrets"]> = {},
  caller: ToolGateState["caller"] = { kind: "person" },
): ToolGateState {
  return {
    caller,
    isTrusted: true,
    secrets: {
      missing: [],
      unreadable: false,
      envFileUnreadable: false,
      ...secrets,
    },
    allowed: [],
  };
}

describe("ToolGateDomainService", () => {
  it("lets a person run a tool they trust without a question", () => {
    expect(gate.verdictOf(state())).toEqual({ kind: "run" });
  });

  it("refuses a person a version they do not trust, before it looks at its secrets", () => {
    expect(
      gate.verdictOf({ ...state({ missing: ["A_KEY"] }), isTrusted: false }),
    ).toEqual({
      kind: "refuse",
      reason: expect.stringContaining("not trusted this version"),
    });
  });

  it("fails the call of a person whose secrets are missing, and names them", () => {
    expect(gate.verdictOf(state({ missing: ["A_KEY"] }))).toEqual({
      kind: "fail",
      reason: "A_KEY is missing.",
    });
    expect(gate.verdictOf(state({ missing: ["A_KEY", "B_KEY"] }))).toEqual({
      kind: "fail",
      reason: "A_KEY, B_KEY are missing.",
    });
  });

  it("says when the keychain or the .env could not be read", () => {
    expect(
      gate.verdictOf(state({ missing: ["A_KEY"], unreadable: true })),
    ).toMatchObject({ reason: expect.stringContaining("unlock the keychain") });
    expect(
      gate.verdictOf(state({ missing: ["A_KEY"], envFileUnreadable: true })),
    ).toMatchObject({ reason: expect.stringContaining(".env") });
  });

  it("refuses an agent and a flow for now", () => {
    const taskId = "task";

    expect(
      gate.verdictOf(state({}, { kind: "agent", taskId, sessionId: "s" })),
    ).toEqual({ kind: "refuse", reason: "An agent cannot run a tool yet." });
    expect(
      gate.verdictOf(
        state({}, { kind: "flow", taskId, runId: "r", stepSeq: 1 }),
      ),
    ).toEqual({ kind: "refuse", reason: "A flow cannot run a tool yet." });
  });
});
