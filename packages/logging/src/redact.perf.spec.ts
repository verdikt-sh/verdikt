import { redact, redactText } from "@repo/logging/redact";
import { describe, expect, it } from "vitest";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";

const HOSTILE_BUDGET_MS = 250;

const BOMB_BUDGET_MS = 2000;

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
  ])("masks %s within its budget", (form, unit) => {
    const text = fill(unit);

    const start = performance.now();
    redactText(text);
    const tookMs = performance.now() - start;

    recordPerfFigure({
      name: `Logging: redact 64 KiB of ${form} (one run)`,
      value: tookMs,
      budget: HOSTILE_BUDGET_MS,
    });
    expect(tookMs).toBeLessThan(HOSTILE_BUDGET_MS);
  });
});

describe("redact on a hostile object", () => {
  it("stops at a toJSON that multiplies itself within its budget", () => {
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
      budget: BOMB_BUDGET_MS,
    });
    expect(tookMs).toBeLessThan(BOMB_BUDGET_MS);
  });
});
