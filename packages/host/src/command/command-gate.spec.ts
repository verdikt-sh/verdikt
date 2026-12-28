import {
  type Actor,
  AT_THE_TERMINAL,
  AT_THE_WINDOW,
} from "@repo/host/command/actor";
import {
  CommandGate,
  type JudgedCall,
  NO_FACTS,
} from "@repo/host/command/command-gate";
import type { AskRule, ProcedureEffect } from "@repo/sdk/commands";
import { describe, expect, it } from "vitest";

const AGENT: Actor = { kind: "session", taskId: "t", sessionId: "s" };
const SCRIPT: Actor = { kind: "step", taskId: "t", runId: "r", seq: 1 };
const READ: ProcedureEffect = { effect: "read" };
const ACT: ProcedureEffect = { effect: "act", question: "pin the task" };
const DELETE: ProcedureEffect = {
  effect: "ask",
  asks: "cannot-undo",
  question: "delete the document",
};
const TRUST: ProcedureEffect = {
  effect: "ask",
  asks: "widens-rights",
  question: "trust the script",
  review: "scripts",
};
const STOP: ProcedureEffect = {
  effect: "act",
  asksWhen: ["removes-lanes"],
  question: "stop the run",
};

interface CallShape {
  readonly ownTask?: boolean;
  readonly holds?: readonly AskRule[];
}

function call(
  effect: ProcedureEffect,
  { ownTask = false, holds = [] }: CallShape = {},
): JudgedCall {
  return {
    path: "a.b",
    effect,
    facts: { ownTask, holds: new Set(holds), reasons: [] },
  };
}

describe("CommandGate", () => {
  const gate = new CommandGate();

  it("asks an agent's user once for a list, naming only the calls that ask", () => {
    expect(
      gate.verdictOf(AGENT, [call(TRUST), call(ACT), call(DELETE)]),
    ).toEqual({ kind: "ask", asking: [0, 2] });
  });

  it("lets an agent read and act", () => {
    expect(gate.verdictOf(AGENT, [call(READ), call(ACT), call(STOP)])).toEqual({
      kind: "go",
    });
  });

  it("asks when a rule of the card holds, and only a rule of the card", () => {
    expect(
      gate.verdictOf(AGENT, [call(STOP, { holds: ["removes-lanes"] })]).kind,
    ).toBe("ask");
    expect(
      gate.verdictOf(AGENT, [call(STOP, { holds: ["wider-rights"] })]).kind,
    ).toBe("go");
  });

  it("lets a script act on its own task only", () => {
    expect(gate.verdictOf(SCRIPT, [call(READ)]).kind).toBe("go");
    expect(gate.verdictOf(SCRIPT, [call(ACT, { ownTask: true })]).kind).toBe(
      "go",
    );
    expect(gate.verdictOf(SCRIPT, [call(ACT)]).kind).toBe("ask");
    expect(gate.verdictOf(SCRIPT, [call(DELETE, { ownTask: true })]).kind).toBe(
      "ask",
    );
  });

  it("confirms with a person at a terminal only what cannot be undone", () => {
    expect(gate.verdictOf(AT_THE_TERMINAL, [call(DELETE)]).kind).toBe(
      "confirm",
    );
    expect(
      gate.verdictOf(AT_THE_TERMINAL, [
        call(STOP, { holds: ["removes-lanes"] }),
      ]).kind,
    ).toBe("go");
    expect(gate.verdictOf(AT_THE_TERMINAL, [call(TRUST), call(ACT)]).kind).toBe(
      "go",
    );
    expect(gate.verdictOf(AT_THE_WINDOW, [call(DELETE)]).kind).toBe("go");
  });

  it.each(["commandQuestion.answer", "tool.answer", "tool.run"])(
    "never lets an agent or a script do %s in the user's place",
    (path) => {
      const only = { path, effect: TRUST, facts: NO_FACTS };
      expect(gate.verdictOf(AGENT, [only])).toEqual({
        kind: "person-only",
        path,
      });
      expect(gate.verdictOf(SCRIPT, [only]).kind).toBe("person-only");
      expect(gate.verdictOf(AT_THE_TERMINAL, [only]).kind).toBe("go");
    },
  );
});
