import { LogDigestService } from "@repo/core/modules/problem-report/services/log-digest/log-digest.service";
import { describe, expect, it } from "vitest";

const REQUEST_ID = "0190a3c2-7b1e-7c00-8000-0000000000aa";

function line(second: number, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({
    time: `2026-12-05T09:12:${String(second).padStart(2, "0")}.000Z`,
    level: "info",
    service: "host",
    msg: "rpc call failed",
    ...fields,
  });
}

function digest(lines: string[], requestId: string | null = null) {
  return new LogDigestService().digest({ lines, requestId });
}

describe("LogDigestService", () => {
  it("gives of a line only names Verdikt knows", () => {
    expect(
      digest([
        line(1, {
          level: "error",
          procedure: "repo.add",
          requestId: REQUEST_ID,
          cwd: "/Users/jane",
          err: {
            type: "RepoException",
            code: "REPO.NOT_A_REPOSITORY",
            message: "jane's words",
            stack: "at /Users/jane",
          },
        }),
      ]).entries,
    ).toEqual([
      {
        at: "2026-12-05T09:12:01.000Z",
        level: "error",
        service: "host",
        message: "rpc call failed",
        procedure: "repo.add",
        requestId: REQUEST_ID,
        errorType: "RepoException",
        errorCode: "REPO.NOT_A_REPOSITORY",
        details: {},
      },
    ]);
  });

  it.each([
    [
      { code: 1, uptimeMs: 1200, pid: 4242 },
      { code: "1", uptimeMs: "1200" },
    ],
    [{ code: null, signal: "SIGKILL" }, { signal: "SIGKILL" }],
    [{ exit: { code: 2, signal: null } }, { code: "2" }],
    [{ code: "jane's words", signal: "jane", count: "/Users/jane" }, {}],
    [{ exit: "jane's words", jane: 3 }, {}],
  ])(
    "gives of the details %j only numbers and names of signals",
    (fields, details) => {
      expect(
        digest([line(1, { ...fields, msg: "host exited, restarting" })])
          .entries,
      ).toMatchObject([{ message: "host exited, restarting", details }]);
      expect(digest([line(1, fields)]).entries[0]?.details).toEqual(details);
    },
  );

  it("says another message in place of one that is not Verdikt's own", () => {
    expect(
      digest([line(1, { service: "renderer", msg: "jane's words" })]).entries,
    ).toMatchObject([{ service: "renderer", message: "another message" }]);
  });

  it("tells the last thirty actions, newest first, and no log line of them", () => {
    const lines = Array.from({ length: 40 }, (_, second) =>
      line(second, { msg: "activity", kind: "action", name: "task.create" }),
    );

    const { actions, entries } = digest(lines);

    expect(entries).toEqual([]);
    expect(actions).toHaveLength(30);
    expect(actions[0]).toEqual({
      at: "2026-12-05T09:12:39.000Z",
      kind: "action",
      name: "task.create",
    });
  });

  it.each([
    ["screen", "/tasks/$taskId"],
    ["shortcut", "new-task"],
    ["command", "page:settings/reports"],
    ["command", "link"],
  ])("keeps the %s %s", (kind, name) => {
    expect(
      digest([line(1, { msg: "activity", kind, name })]).actions,
    ).toMatchObject([{ kind, name }]);
  });

  it("skips a line that is no log line", () => {
    expect(digest(["", "{", "{}", "[]"])).toEqual({ actions: [], entries: [] });
  });
});
