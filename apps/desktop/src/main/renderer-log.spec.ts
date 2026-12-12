import { EventEmitter } from "node:events";

import type { LogFields, Logger } from "@repo/logging/logger";
import { ACTIVITY_PREFIX } from "@repo/sdk/electron-bridge";
import type { WebContents } from "electron";
import { beforeEach, describe, expect, it } from "vitest";

import {
  captureRendererLogs,
  RENDERER_MESSAGE_BURST,
  RENDERER_MESSAGE_MAX_LENGTH,
  RENDERER_MESSAGE_WINDOW_MS,
} from "./renderer-log.js";

type Entry = { level: string; message: string; fields: LogFields | null };

class RecordingLogger implements Logger {
  public constructor(private readonly entries: Entry[]) {}

  public trace(message: string, fields?: LogFields): void {
    this.record("trace", { message, fields: fields ?? null });
  }

  public debug(message: string, fields?: LogFields): void {
    this.record("debug", { message, fields: fields ?? null });
  }

  public info(message: string, fields?: LogFields): void {
    this.record("info", { message, fields: fields ?? null });
  }

  public warn(message: string, fields?: LogFields): void {
    this.record("warn", { message, fields: fields ?? null });
  }

  public error(message: string, fields?: LogFields): void {
    this.record("error", { message, fields: fields ?? null });
  }

  public fatal(message: string, fields?: LogFields): void {
    this.record("fatal", { message, fields: fields ?? null });
  }

  public child(): Logger {
    return this;
  }

  private record(
    level: string,
    { message, fields }: { message: string; fields: LogFields | null },
  ): void {
    this.entries.push({ level, message, fields });
  }
}

type Level = "debug" | "info" | "warning" | "error";

describe("captureRendererLogs", () => {
  let entries: Entry[];
  let contents: EventEmitter;
  let clock: number;

  function capture(verbose: boolean): void {
    captureRendererLogs(contents as unknown as WebContents, {
      logger: new RecordingLogger(entries),
      verbose,
      now: () => clock,
    });
  }

  function say(level: Level, message = "hello"): void {
    contents.emit("console-message", {
      level,
      message,
      lineNumber: 3,
      sourceId: "app.js",
    });
  }

  beforeEach(() => {
    entries = [];
    contents = new EventEmitter();
    clock = 0;
  });

  it("keeps only warnings and errors when not verbose", () => {
    capture(false);

    for (const level of ["debug", "info", "warning", "error"] as const) {
      say(level);
    }

    expect(entries.map((entry) => entry.level)).toEqual(["warn", "error"]);
  });

  it("keeps every level when verbose, with where the message comes from", () => {
    capture(true);

    say("debug");
    say("info");

    expect(entries).toEqual([
      {
        level: "debug",
        message: "hello",
        fields: { source: "app.js", line: 3 },
      },
      {
        level: "info",
        message: "hello",
        fields: { source: "app.js", line: 3 },
      },
    ]);
  });

  function act(name: string): void {
    say(
      "info",
      `${ACTIVITY_PREFIX}${JSON.stringify({ kind: "screen", name })}`,
    );
  }

  it.each([false, true])(
    "keeps an activity as a field, verbose or not (%s)",
    (verbose) => {
      capture(verbose);

      act("/tasks/$taskId");

      expect(entries).toEqual([
        {
          level: "info",
          message: "activity",
          fields: { kind: "screen", name: "/tasks/$taskId" },
        },
      ]);
    },
  );

  it.each(["not json", "null", '{"kind":"screen"}'])(
    "drops an activity it cannot read: %s",
    (text) => {
      capture(false);

      say("info", `${ACTIVITY_PREFIX}${text}`);

      expect(entries).toEqual([]);
    },
  );

  it("never lets a burst of activities hide an error, nor the reverse", () => {
    capture(false);

    for (let index = 0; index < RENDERER_MESSAGE_BURST + 5; index += 1) {
      act("/home");
    }
    for (let index = 0; index < RENDERER_MESSAGE_BURST + 5; index += 1) {
      say("error", "broken");
    }
    act("/home");

    expect(
      entries.filter((entry) => entry.message === "activity"),
    ).toHaveLength(RENDERER_MESSAGE_BURST);
    expect(entries.filter((entry) => entry.level === "error")).toHaveLength(
      RENDERER_MESSAGE_BURST,
    );
  });

  it("truncates a long message", () => {
    capture(false);

    say("error", "x".repeat(RENDERER_MESSAGE_MAX_LENGTH + 10));

    expect(entries[0]?.message).toHaveLength(RENDERER_MESSAGE_MAX_LENGTH);
  });

  it("drops a burst and says how many it dropped when the next window opens", () => {
    capture(false);

    for (let index = 0; index < RENDERER_MESSAGE_BURST + 5; index += 1) {
      say("error", `line ${index}`);
    }
    expect(entries).toHaveLength(RENDERER_MESSAGE_BURST);

    clock += RENDERER_MESSAGE_WINDOW_MS;
    say("error", "after");

    expect(entries.slice(RENDERER_MESSAGE_BURST)).toEqual([
      {
        level: "warn",
        message: "renderer messages dropped",
        fields: { dropped: 5 },
      },
      {
        level: "error",
        message: "after",
        fields: { source: "app.js", line: 3 },
      },
    ]);
  });

  it("logs the renderer's lifecycle failures, but not an aborted load", () => {
    capture(false);

    contents.emit(
      "render-process-gone",
      {},
      { reason: "crashed", exitCode: 11 },
    );
    contents.emit("preload-error", {}, "/preload.cjs", new Error("boom"));
    contents.emit("unresponsive");
    contents.emit("responsive");
    contents.emit(
      "did-fail-load",
      {},
      -3,
      "ERR_ABORTED",
      "verdikt-app://app/",
      true,
    );
    contents.emit(
      "did-fail-load",
      {},
      -6,
      "ERR_FILE_NOT_FOUND",
      "verdikt-app://app/",
      true,
    );

    expect(entries.map(({ level, message }) => [level, message])).toEqual([
      ["error", "renderer process gone"],
      ["error", "preload script failed"],
      ["warn", "renderer unresponsive"],
      ["info", "renderer responsive again"],
      ["error", "page failed to load"],
    ]);
    expect(entries[4]?.fields).toEqual({
      errorCode: -6,
      errorDescription: "ERR_FILE_NOT_FOUND",
      url: "verdikt-app://app/",
      isMainFrame: true,
    });
  });
});
