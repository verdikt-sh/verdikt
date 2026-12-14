import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createPinoLogger } from "@repo/logging/logger";
import { describe, expect, it } from "vitest";

class RecordingDestination {
  public readonly records: Record<string, unknown>[] = [];

  public write(line: string): void {
    this.records.push(JSON.parse(line));
  }
}

describe("createPinoLogger", () => {
  it("writes one JSON line per entry, with its level named", () => {
    const destination = new RecordingDestination();
    const logger = createPinoLogger({
      level: "info",
      bindings: { service: "server" },
      destination,
    });

    logger.info("request completed", { statusCode: 200 });

    expect(destination.records).toEqual([
      {
        level: "info",
        severity: "INFO",
        time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        service: "server",
        statusCode: 200,
        msg: "request completed",
      },
    ]);
  });

  it("names each level's severity as Google Cloud Logging reads it", () => {
    const destination = new RecordingDestination();
    const logger = createPinoLogger({
      level: "trace",
      bindings: {},
      destination,
    });

    logger.trace("t");
    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");
    logger.fatal("f");

    expect(destination.records.map((record) => record.severity)).toEqual([
      "DEBUG",
      "DEBUG",
      "INFO",
      "WARNING",
      "ERROR",
      "CRITICAL",
    ]);
  });

  it("redacts secrets at any depth, in its bindings and its message", () => {
    const destination = new RecordingDestination();
    const logger = createPinoLogger({
      level: "info",
      bindings: { DATABASE_URL: "postgres://u:p@h/db" },
      destination,
    }).child({ clientSecret: "cs" });

    logger.warn("retrying mysql://root:toor@db/app", {
      body: { password: "hunter2", profile: { api_key: "k" } },
      token: "t",
      headers: { "set-cookie": ["sid=1"], authorization: "Bearer t" },
      err: new Error("cannot reach postgres://u:p@h/db"),
    });

    const [record] = destination.records;
    expect(record).toMatchObject({
      msg: "retrying mysql://root:[REDACTED]@db/app",
      DATABASE_URL: "[REDACTED]",
      clientSecret: "[REDACTED]",
      body: { password: "[REDACTED]", profile: { api_key: "[REDACTED]" } },
      token: "[REDACTED]",
      headers: { "set-cookie": "[REDACTED]", authorization: "[REDACTED]" },
      err: {
        type: "Error",
        message: "cannot reach postgres://u:[REDACTED]@h/db",
      },
    });
    expect(JSON.stringify(record)).not.toMatch(/hunter2|toor|sid=1|:p@/);
  });

  it("drops the entries below its level", () => {
    const destination = new RecordingDestination();
    const logger = createPinoLogger({
      level: "warn",
      bindings: {},
      destination,
    });

    logger.debug("ignored");
    logger.child({ context: "Database" }).error("kept");

    expect(destination.records).toEqual([
      expect.objectContaining({ context: "Database", msg: "kept" }),
    ]);
  });

  it("writes each line to a file path synchronously, creating its folder", () => {
    const directory = mkdtempSync(join(tmpdir(), "verdikt-logging-"));
    try {
      const path = join(directory, "nested", "app.log");
      const logger = createPinoLogger({
        level: "info",
        bindings: { service: "host" },
        destination: path,
      });

      logger.info("one");
      logger.fatal("two");

      expect(
        readFileSync(path, "utf8")
          .trim()
          .split("\n")
          .map((line): unknown => JSON.parse(line)),
      ).toEqual([
        expect.objectContaining({ level: "info", msg: "one" }),
        expect.objectContaining({ level: "fatal", msg: "two" }),
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
