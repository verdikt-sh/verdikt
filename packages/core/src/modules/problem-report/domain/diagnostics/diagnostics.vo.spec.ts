import type {
  DiagnosticsFields,
  LogEntry,
} from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.types";
import { DiagnosticsVO } from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.vo";
import { describe, expect, it } from "vitest";

const AT = "2026-12-05T09:12:03.120Z";

const LOG: LogEntry = {
  at: AT,
  level: "error",
  service: "host",
  message: "rpc call failed",
  procedure: "task.list",
  requestId: "r-1",
  errorType: "TypeError",
  errorCode: "TASK_LOST",
  details: { code: "1", signal: "SIGKILL" },
};

const FIELDS: DiagnosticsFields = {
  versions: {
    app: "0.3.0",
    channel: "beta",
    os: "macOS 15.1",
    machine: "Apple M1, 8 cores, 16 GB",
    agents: [
      { label: "Claude Code", version: "2.4.1" },
      { label: "Codex", version: "not found" },
    ],
    server: "0.2.0",
  },
  screen: "/tasks/$taskId",
  failure: {
    code: "TASK_LOST",
    requestId: "r-1",
    procedure: "task.list",
    at: AT,
  },
  session: [{ at: AT, event: "PreToolUse", status: "working" }],
  environment: ["CLAUDE_CONFIG_DIR"],
  actions: [{ at: AT, kind: "action", name: "task.create" }],
  logs: [LOG],
};

function textOf(changes: Partial<DiagnosticsFields> = {}): string {
  return new DiagnosticsVO({ ...FIELDS, ...changes }).text;
}

describe("DiagnosticsVO", () => {
  it("renders every section, in order, inside a code block", () => {
    expect(textOf()).toBe(`\`\`\`text
Versions:
  Verdikt: 0.3.0 (beta)
  Operating system: macOS 15.1
  Machine: Apple M1, 8 cores, 16 GB
  Claude Code: 2.4.1
  Codex: not found
  Server: 0.2.0

Screen:
  /tasks/$taskId
  Failed: TASK_LOST at=${AT} procedure=task.list request=r-1

Session:
  ${AT} PreToolUse working

Environment:
  CLAUDE_CONFIG_DIR

Recent actions:
  ${AT} action task.create

Logs:
  ${AT} error host rpc call failed procedure=task.list request=r-1 code=1 signal=SIGKILL | TypeError TASK_LOST
\`\`\`
`);
  });

  it("says what it could not find, one section at a time", () => {
    const text = textOf({
      versions: null,
      failure: null,
      session: null,
      environment: null,
      actions: null,
      logs: null,
    });

    for (const title of [
      "Versions",
      "Session",
      "Environment",
      "Recent actions",
      "Logs",
    ]) {
      expect(text).toContain(`${title}: not available`);
    }
    expect(text).toContain("Screen:\n  /tasks/$taskId\n\n");
  });

  it("says a section has nothing to tell", () => {
    const text = textOf({
      session: [],
      environment: [],
      actions: [],
      logs: [],
    });

    expect(text).toContain("Session: no event received yet");
    expect(text).toContain("Environment: none");
    expect(text).toContain("Recent actions: none");
    expect(text).toContain("Logs: none");
  });

  it("says no session is on screen", () => {
    expect(textOf({ session: "not-on-screen" })).toContain(
      "Session: none on screen\n",
    );
  });

  it("leaves out of a line what the log did not say", () => {
    const text = textOf({
      logs: [
        {
          ...LOG,
          procedure: null,
          requestId: null,
          errorType: null,
          errorCode: null,
          details: {},
        },
      ],
    });

    expect(text).toContain(`  ${AT} error host rpc call failed\n`);
  });

  it("closes its code block only where it ends, whatever the content", () => {
    const text = textOf({ logs: [{ ...LOG, message: "a ```` fence" }] });

    expect(text.startsWith("`````text\n")).toBe(true);
    expect(text.endsWith("\n`````\n")).toBe(true);
  });

  it("drops the last log lines beyond what an issue can hold", () => {
    const logs = Array.from({ length: 500 }, (_, index) => ({
      ...LOG,
      message: `${index} ${"x".repeat(200)}`,
    }));
    const text = textOf({ logs });

    expect(text.length).toBeLessThan(41_000);
    expect(text).toContain("host 0 xxx");
    expect(text).not.toContain("host 499 xxx");
  });
});
