import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { startLogging } from "./logger.js";

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "verdikt-logger-"));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function read(file: string): string {
  return readFileSync(join(directory, file), "utf8");
}

function records(name: string): Record<string, unknown>[] {
  return read(`${name}.log`)
    .trim()
    .split("\n")
    .map((line): Record<string, unknown> => JSON.parse(line));
}

describe("startLogging", () => {
  it("writes main and renderer lines to main.log with their service and the run, as they happen", () => {
    const logging = startLogging({ directory, dev: false, primary: true });

    logging.main.info("host ready", { pid: 42 });
    logging.renderer.warn("page warned");
    logging.main.debug("too detailed");

    expect(records("main")).toEqual([
      {
        level: "info",
        severity: "INFO",
        time: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        run: logging.run,
        service: "main",
        pid: 42,
        msg: "host ready",
      },
      {
        level: "warn",
        severity: "WARNING",
        time: expect.any(String),
        run: logging.run,
        service: "renderer",
        msg: "page warned",
      },
    ]);
  });

  it("masks secrets in messages and fields", () => {
    const logging = startLogging({ directory, dev: false, primary: true });

    logging.main.error("cannot reach postgres://u:hunter2@h/db", {
      apiKey: "sk-1",
      err: new Error("token=abc"),
    });

    expect(records("main")).toEqual([
      expect.objectContaining({
        msg: "cannot reach postgres://u:[REDACTED]@h/db",
        apiKey: "[REDACTED]",
        err: expect.objectContaining({ message: "token=[REDACTED]" }),
      }),
    ]);
  });

  it("writes host lines to host.log untouched, rotating the previous launch's", () => {
    writeFileSync(join(directory, "host.log"), "previous\n");
    const logging = startLogging({ directory, dev: true, primary: true });

    logging.openHostLog().write('{"service":"host","msg":"booted"}');

    expect(records("host")).toEqual([{ service: "host", msg: "booted" }]);
    expect(read("host.1.log")).toBe("previous\n");
  });

  it("appends to the running instance's main.log and leaves host.log alone in a second instance", () => {
    writeFileSync(join(directory, "main.log"), "running\n");

    const logging = startLogging({ directory, dev: false, primary: false });
    logging.main.info("another instance is running");

    expect(read("main.log")).toMatch(/^running\n\{.*"another instance/);
    expect(existsSync(join(directory, "main.1.log"))).toBe(false);
    expect(existsSync(join(directory, "host.log"))).toBe(false);
  });
});
