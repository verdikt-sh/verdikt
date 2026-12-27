import {
  ToolEndingDomainService,
  type ToolExit,
} from "@repo/core/modules/tool/domain/services/tool-ending/tool-ending.domain-service";
import { describe, expect, it } from "vitest";

const service = new ToolEndingDomainService();
const UNREAD = "SyntaxError: Unexpected token ':'";

function exit(more: Partial<ToolExit> = {}): ToolExit {
  return {
    stopped: false,
    timedOut: false,
    timeoutMs: 600_000,
    code: 1,
    signal: null,
    lines: [],
    runner: { language: "py", runsWith: "python3" },
    ...more,
  };
}

function lines(stream: "out" | "err", ...texts: string[]): ToolExit["lines"] {
  return texts.map((text, n) => ({ n, stream, text }));
}

function typescript(version: string | null, error = UNREAD): string | null {
  const last = version === null ? [] : ["", `Node.js v${version}`];
  return service.endOf(
    exit({
      runner: { language: "ts", runsWith: "node" },
      lines: lines("err", error, ...last),
    }),
  ).failure;
}

describe("ToolEndingDomainService", () => {
  it.each([
    {
      error: new TypeError("no room for a b c d"),
      given: ["a b c d"],
      reason: "TypeError: no room for •••",
    },
    {
      error: new Error('bad "one\\ntwo"'),
      given: ["one\ntwo"],
      reason: 'Error: bad "•••"',
    },
    {
      error: new Error("a table is a lock"),
      given: ["a"],
      reason: "Error: ••• table is ••• lock",
    },
    {
      error: new Error("disk is full"),
      given: ["", "x"],
      reason: "Error: disk is full",
    },
    { error: "thrown", given: ["thrown"], reason: "not an error" },
  ])(
    "says why $error stopped a start, without the values $given",
    ({ error, given, reason }) => {
      expect(service.reasonOf({ error, given })).toBe(reason);
    },
  );

  it("passes on 0", () => {
    expect(service.endOf(exit({ code: 0 }))).toEqual({
      ending: "code",
      failure: null,
    });
  });

  it("tells a stop, then a time limit, then a signal", () => {
    const signal = "SIGTERM";

    expect(
      service.endOf(exit({ stopped: true, timedOut: true, signal })),
    ).toEqual({ ending: "stopped", failure: "It was stopped." });
    expect(service.endOf(exit({ timedOut: true, signal }))).toEqual({
      ending: "timeout",
      failure: "It was stopped after 10 minutes, its time limit.",
    });
    expect(service.endOf(exit({ code: null, signal }))).toEqual({
      ending: "signal",
      failure: "It was ended by SIGTERM.",
    });
  });

  it.each([
    [3_600_000, "1 hour"],
    [90_000, "90 seconds"],
    [60_000, "1 minute"],
  ])("speaks %i ms as %s", (timeoutMs, words) => {
    expect(service.endOf(exit({ timedOut: true, timeoutMs })).failure).toBe(
      `It was stopped after ${words}, its time limit.`,
    );
  });

  it("gives the last lines of stderr, else of stdout, else the code", () => {
    const errors = lines("err", "1", "2", "3", "", "4", "5", "6", " ");

    expect(
      service.endOf(exit({ lines: [...errors, ...lines("out", "x")] })).failure,
    ).toBe("2\n3\n4\n5\n6");
    expect(service.endOf(exit({ lines: lines("out", "x") })).failure).toBe("x");
    expect(service.endOf(exit({ code: 3 })).failure).toBe(
      "It exited with code 3.",
    );
  });

  it.each([
    { version: "18.20.4", error: UNREAD, shown: "18.20" },
    {
      version: "20.11.0",
      error: 'TypeError [ERR_UNKNOWN_FILE_EXTENSION]: ".ts"',
      shown: "20.11",
    },
    { version: "22.17.1", error: UNREAD, shown: "22.17" },
    { version: "23.5.0", error: UNREAD, shown: "23.5" },
  ])("says Node $version cannot read TypeScript", (node) => {
    const { version, error, shown } = node;
    expect(typescript(version, error)).toBe(
      `The Node ${shown} on your PATH cannot read TypeScript: it takes Node 22.18 or later.`,
    );
  });

  it("says it of a Node that does not tell its version", () => {
    expect(typescript(null)).toBe(
      "The Node on your PATH cannot read TypeScript: it takes Node 22.18 or later.",
    );
  });

  it("leaves the words of a Node that reads TypeScript, and of another error", () => {
    expect(typescript("22.18.0")).toContain(UNREAD);
    expect(typescript("24.1.0")).toContain(UNREAD);
    expect(typescript("18.0.0", "Error: no such client")).toContain(
      "no such client",
    );
  });

  it.each([
    [{ command: "ruby", code: "ENOENT" }, "ruby is not on your PATH."],
    [{ command: "/opt/x", code: "ENOENT" }, "/opt/x does not exist."],
    [
      { command: "/opt/x", code: "EACCES" },
      "/opt/x is not a program this computer can run.",
    ],
    [
      { command: "bash", code: "E2BIG" },
      "Its values are too long to be passed to a script.",
    ],
    [
      { command: "bash", code: null },
      "Verdikt could not start it: see the app's log for the reason.",
    ],
  ])("says why %j did not start", (error, words) => {
    expect(service.notStarted(error)).toBe(words);
  });
});
