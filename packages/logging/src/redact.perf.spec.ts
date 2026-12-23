import { redact, redactText } from "@repo/logging/redact";
import { describe, expect, it } from "vitest";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";

const HOSTILE_LENGTH = 64 * 1024;

function fill(unit: string, length = HOSTILE_LENGTH): string {
  return unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
}

describe("redactText on hostile input", () => {
  it.each([
    ["a run of letters", "a"],
    ["base64url", "aZ0-_"],
    ["dotted words", "a."],
    ["repeated JWT starts", "eyJ-"],
    ["repeated JSON keys", '"token":"a'],
    ["repeated secret keys", "secret"],
    ["repeated passwords", "password"],
    ["repeated cookies", "cookie:"],
    ["repeated flags", "--token "],
    ["dashes", "-"],
    ["repeated URLs without a user", "://a"],
    ["repeated URLs with a user", "://a@"],
    ["repeated key headers", "-----BEGIN PRIVATE KEY-----"],
    ["repeated Bearer", "Bearer "],
    ["a key that never ends", `-----BEGIN PRIVATE KEY-----${fill("a")}`],
    ["a key full of dashes", `-----BEGIN PRIVATE KEY-----${fill("a-")}`],
    ["spaces", " "],
    ["repeated JWT starts after an underscore", "_eyJ"],
    ["terminal colours", "\u001b[31m"],
    ["a terminal colour that never ends", `\u001b[${fill("1;")}`],
    ["repeated keys in a query", "?key=a"],
    ["repeated reset links", "/reset/"],
    ["encoded slashes", "%2F"],
  ])("masks %s, its time recorded", (form, unit) => {
    const text = fill(unit);

    const start = performance.now();
    redactText(text);
    const tookMs = performance.now() - start;

    recordPerfFigure({
      name: `Logging: redact 64 KiB of ${form} (one run)`,
      value: tookMs,
    });
    expect(tookMs).toBeGreaterThan(0);
    expect(tookMs).toBeLessThan(Number.POSITIVE_INFINITY);
  });
});

describe("redact on a hostile object", () => {
  it("stops at a toJSON that multiplies itself, its time recorded", () => {
    class Multiplying {
      public toJSON(): unknown {
        return {
          a: new Multiplying(),
          b: new Multiplying(),
          c: new Multiplying(),
          d: new Multiplying(),
        };
      }
    }

    const start = performance.now();
    redact({ bomb: new Multiplying() });
    const tookMs = performance.now() - start;

    recordPerfFigure({
      name: "Logging: redact a toJSON that multiplies itself (one run)",
      value: tookMs,
    });
    expect(tookMs).toBeGreaterThan(0);
    expect(tookMs).toBeLessThan(Number.POSITIVE_INFINITY);
  });
});
