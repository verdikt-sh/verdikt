import { TerminalAggregate } from "@repo/core/modules/terminal/domain/terminal/terminal.aggregate";
import { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import { describe, expect, it } from "vitest";

const OPENED_AT = new Date("2026-03-01T08:00:00Z");
const LATER = new Date("2026-03-01T08:00:05Z");

function attached(): TerminalAggregate {
  return TerminalAggregate.open({
    id: "terminal-1",
    program: "agent",
    at: OPENED_AT,
  });
}

describe("TerminalAggregate", () => {
  it("opens attached to its page", () => {
    const terminal = attached();

    expect(terminal.isAttached).toBe(true);
    expect(terminal.isDetached).toBe(false);
    expect(terminal.isClosing).toBe(false);
    expect(terminal.program).toBe("agent");
    expect(terminal.createdAt).toBe(OPENED_AT);
    expect(terminal.updatedAt).toBe(OPENED_AT);
  });

  it("stamps each change of state with the instant it is given", () => {
    const terminal = attached();

    terminal.detach(LATER);

    expect(terminal.updatedAt).toBe(LATER);
    expect(terminal.createdAt).toBe(OPENED_AT);
  });

  it("keeps its updatedAt when told to enter the state it is in", () => {
    const terminal = attached();

    terminal.attach(LATER);

    expect(terminal.updatedAt).toBe(OPENED_AT);
  });

  it("is attached again once detached", () => {
    const terminal = attached();

    terminal.detach(LATER);
    expect(terminal.isDetached).toBe(true);
    expect(terminal.isAttached).toBe(false);

    terminal.attach(LATER);
    expect(terminal.isAttached).toBe(true);
  });

  it("can be attached while still attached, as a page that comes back before its old port is seen closed", () => {
    const terminal = attached();

    terminal.attach(LATER);

    expect(terminal.isAttached).toBe(true);
  });

  it("is closing from the start of its close until it is closed", () => {
    const terminal = attached();
    terminal.detach(LATER);

    terminal.beginClose(LATER);
    expect(terminal.isClosing).toBe(true);
    expect(terminal.isDetached).toBe(false);

    terminal.close(LATER);
    expect(terminal.isClosing).toBe(false);
    expect(terminal.isAttached).toBe(false);
  });

  it("stopped its program once its close began, unless the close found the program already ended", () => {
    const stopped = attached();
    const foundEnded = attached();

    expect(stopped.stoppedItsProgram).toBe(false);
    stopped.beginClose(LATER);
    foundEnded.beginClose(LATER);
    foundEnded.closeFoundProgramEnded();

    expect(stopped.stoppedItsProgram).toBe(true);
    expect(foundEnded.stoppedItsProgram).toBe(false);
  });

  it.each([
    ["closing", (terminal: TerminalAggregate) => terminal.beginClose(LATER)],
    ["closed", (terminal: TerminalAggregate) => terminal.close(LATER)],
  ])(
    "refuses to attach, detach or close again a %s terminal, as gone",
    (_state, end) => {
      const terminal = attached();
      end(terminal);

      expect(() => terminal.attach(LATER)).toThrow(TerminalGoneException);
      expect(() => terminal.detach(LATER)).toThrow(TerminalGoneException);
      expect(() => terminal.beginClose(LATER)).toThrow(TerminalGoneException);
    },
  );
});
