import { scrub } from "@repo/logging/scrub";
import type { KnownValue, TextKind } from "@repo/logging/scrub";
import { describe, expect, it } from "vitest";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";

const TEXT_LENGTH = 64 * 1024;

const HOSTILE_LENGTH = 32 * 1024;

const MANY_VALUES: readonly KnownValue[] = Array.from(
  { length: 10_000 },
  (_, index) => ({
    kind: "title" as const,
    value: `Task ${String(index)} of the board`,
  }),
);

function fill(unit: string, length = TEXT_LENGTH): string {
  return unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
}

describe("scrub with ten thousand known values", () => {
  it.each([
    ["log lines", "12:00:00 error host rpc call failed session/start\n"],
    ["words that start like the values", "task 1 of the boar "],
    ["a run of letters", "a"],
    ["repeated addresses", "a@a."],
    ["nested folders", "/a"],
    ["quoted nested folders", "'/a"],
    ["repeated labels", "[repo]"],
    ["a run of @", "@"],
    ["repeated apostrophes", "a'"],
  ])("cleans 64 KiB of %s, its time recorded", (form, unit) => {
    const text = fill(unit);

    const start = performance.now();
    scrub(text, MANY_VALUES);
    const tookMs = performance.now() - start;

    recordPerfFigure({
      name: `Logging: scrub 64 KiB of ${form} (one run)`,
      value: tookMs,
    });
    expect(tookMs).toBeGreaterThan(0);
    expect(tookMs).toBeLessThan(Number.POSITIVE_INFINITY);
  });
});

const DEVICE: readonly KnownValue[] = [{ kind: "device", value: "janes-mac" }];

function hostile(unit: string): string {
  return fill(unit, HOSTILE_LENGTH);
}

describe("scrub of a text made to be slow", () => {
  it.each<[TextKind, string, string]>(
    (["words", "generated"] as const).flatMap((kind) =>
      [
        hostile("@"),
        hostile("a'"),
        hostile("'a"),
        hostile("a@1"),
        hostile("a@"),
        hostile("/@a"),
        hostile("a%40"),
        hostile("%2B"),
        hostile("a.%2B"),
        hostile("%3Da"),
        `a%40${hostile("a.")}`,
        `a%40${hostile("1.")}`,
        `/a/${hostile(")")}x`,
        `a@1.2.3${hostile("-")}a`,
        `a@1.2.3${hostile("-a")}.a`,
        `janes-mac.a${hostile("-")}a`,
      ].map((text): [TextKind, string, string] => [
        kind,
        text.slice(0, 12),
        text,
      ]),
    ),
  )(
    "cleans, in %s, 32 KiB that start with %s, its time recorded",
    (kind, start, text) => {
      const from = performance.now();
      scrub(text, DEVICE, { text: kind });
      const tookMs = performance.now() - from;

      recordPerfFigure({
        name: `Logging: scrub 32 KiB that start with ${start} in ${kind} (one run)`,
        value: tookMs,
      });
      expect(tookMs).toBeGreaterThan(0);
      expect(tookMs).toBeLessThan(Number.POSITIVE_INFINITY);
    },
  );
});
