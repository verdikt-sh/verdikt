import { LogDigestService } from "@repo/core/modules/problem-report/services/log-digest/log-digest.service";
import * as fc from "fast-check";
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

function at(index: number): string {
  return new Date(Date.UTC(2026, 11, 5, 9, 0, index)).toISOString();
}

function ofRequest(index: number): boolean {
  return index % 7 === 0;
}

function isProblem(index: number): boolean {
  return index % 2 === 1;
}

function newest(kept: (index: number) => boolean, share: number): string[] {
  return Array.from({ length: 400 }, (_, index) => 399 - index)
    .filter(kept)
    .slice(0, share)
    .map(at);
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

  it("puts the lines of the failed request first, then the problems, then the rest, each newest first and cut to its share", () => {
    const levels = ["info", "warn", "debug", "error", "trace", "fatal"];
    const lines = Array.from({ length: 400 }, (_, index) =>
      line(0, {
        time: at(index),
        level: levels[index % levels.length],
        requestId: ofRequest(index) ? REQUEST_ID : null,
      }),
    );

    const { entries } = digest(lines.toReversed(), REQUEST_ID);

    expect(entries.map((entry) => entry.at)).toEqual([
      ...newest(ofRequest, 20),
      ...newest((index) => !ofRequest(index) && isProblem(index), 60),
      ...newest((index) => !ofRequest(index) && !isProblem(index), 40),
    ]);
  });

  it("takes no line without a request for one of the failed request when none is named", () => {
    const { entries } = digest([
      line(1, { requestId: null }),
      line(2, { level: "error", requestId: REQUEST_ID }),
      line(3),
    ]);

    expect(entries.map((entry) => entry.at.slice(17, 19))).toEqual([
      "02",
      "03",
      "01",
    ]);
  });

  it("says nothing of a request, a procedure or an error a line does not name", () => {
    expect(digest([line(1), line(2, { err: { type: 3 } })]).entries).toEqual(
      ["02", "01"].map((second) => ({
        at: `2026-12-05T09:12:${second}.000Z`,
        level: "info",
        service: "host",
        message: "rpc call failed",
        procedure: null,
        requestId: null,
        errorType: null,
        errorCode: null,
        details: {},
      })),
    );
  });

  it("reads a line whose message is no text as another message", () => {
    expect(digest([line(1, { msg: 3 })]).entries).toMatchObject([
      { message: "another message" },
    ]);
  });

  it("tells no action of a line that lacks its kind or its name, or is no activity", () => {
    expect(
      digest([
        line(1, { msg: "activity", kind: "screen" }),
        line(2, { msg: "activity", name: "/tasks/$taskId" }),
        line(3, { kind: "screen", name: "/tasks/$taskId" }),
      ]).actions,
    ).toEqual([]);
  });

  it("lets no words out of a log line, whichever field holds them", async () => {
    const words = fc
      .constantFrom(
        "jane's words",
        "/Users/jane/words",
        "jane@words.example.com",
        "https://words.example.com/jane",
        "token=jane-words",
        "2026-12-05T09:12:01.000Z jane words",
        "task.create jane words",
        "SIGKILL words",
        "TypeError: words",
        "command:words\nnext",
      )
      .chain((text) => fc.constantFrom(text, text.toUpperCase(), `\n${text}`));
    const value = fc.oneof(
      words,
      words.map((text) => ({ type: text, code: text, message: text })),
      words.map((text) => ({ code: text, signal: text, status: text })),
      fc.constantFrom<unknown>(null, 1, true, "screen", "action", "command"),
    );
    const fields = fc.dictionary(
      fc.constantFrom(
        "time",
        "level",
        "service",
        "msg",
        "kind",
        "name",
        "procedure",
        "requestId",
        "err",
        "exit",
        "code",
        "signal",
        "count",
        "cwd",
      ),
      value,
    );

    await fc.assert(
      fc.property(fields, fc.boolean(), (changes, active) => {
        const told = digest([
          line(1, { ...(active ? { msg: "activity" } : {}), ...changes }),
        ]);
        expect(JSON.stringify(told).toLowerCase()).not.toMatch(/jane|words/u);
      }),
      { numRuns: 500, seed: 20_261_222 },
    );
  });
});
