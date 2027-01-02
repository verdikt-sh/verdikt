import type { Occurrence, OccurrenceHold } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import { occurrence } from "~/__tests__/automations";
import {
  lastRunText,
  occurrenceMark,
  occurrenceText,
} from "~/lib/occurrence-words";

const NOW = new Date(2026, 11, 26, 9, 12);

const FETCH = ".verdikt/flows/scripts/fetch.sh";

const AT_EIGHT = new Date(2026, 11, 22, 8, 0).toISOString();

function held(changes: Partial<OccurrenceHold>): Partial<Occurrence> {
  return {
    status: "held",
    hold: {
      reason: "scripts",
      scripts: [],
      commands: [],
      secrets: [],
      servers: [],
      problem: null,
      ...changes,
    },
  };
}

const TEXTS: readonly [string, Partial<Occurrence>][] = [
  ["Starting", { status: "starting" }],
  ["Working", { status: "working" }],
  ["Working, step 1 of 5", { status: "working", step: 1, steps: 5 }],
  ["Waits for you", { status: "waiting" }],
  [
    "Waits for you: is the report right?",
    { status: "waiting", question: "Is the report right?" },
  ],
  [
    "Waits for you: CI is red, go on?",
    { status: "waiting", question: "CI is red, go on?" },
  ],
  ["Done", { status: "done" }],
  [
    "Done, late: this computer was asleep at 08:00",
    { status: "done", lateReason: "asleep", scheduledFor: AT_EIGHT },
  ],
  [
    "Done, late: Verdikt was closed at 08:00",
    { status: "done", lateReason: "closed", scheduledFor: AT_EIGHT },
  ],
  ["Failed", { status: "failed" }],
  [
    "Failed at step 2, analyse",
    { status: "failed", failedStep: { number: 2, name: "analyse" } },
  ],
  [
    "Failed at step 2",
    { status: "failed", failedStep: { number: 2, name: null } },
  ],
  ["Interrupted at step 2 of 3", { status: "interrupted", step: 2, steps: 3 }],
  ["Canceled", { status: "canceled" }],
  [
    "Missed: this computer was asleep",
    { status: "missed", lateReason: "asleep" },
  ],
  ["Done, late", { status: "done", trigger: "catch-up", lateReason: null }],
  ["Missed", { status: "missed", lateReason: null }],
  [
    "Missed 12 runs",
    {
      status: "missed",
      lateReason: null,
      missed: { count: 12, to: AT_EIGHT },
    },
  ],
  [
    "Missed 1,000 or more runs",
    {
      status: "missed",
      lateReason: null,
      missed: { count: 1000, to: AT_EIGHT },
    },
  ],
  ["Missed: Verdikt was closed", { status: "missed", lateReason: "closed" }],
  [
    "Missed 12 runs: this computer was asleep",
    {
      status: "missed",
      lateReason: "asleep",
      missed: { count: 12, to: AT_EIGHT },
    },
  ],
  [
    "Not started: fetch.sh changed, approve it",
    held({ scripts: [{ script: FETCH, reason: "changed" }] }),
  ],
  [
    "Not started: fetch.sh is new, approve it",
    held({ scripts: [{ script: FETCH, reason: "new" }] }),
  ],
  [
    "Not started: 2 scripts to approve",
    held({
      scripts: [
        { script: FETCH, reason: "new" },
        { script: "scripts/send.sh", reason: "changed" },
      ],
    }),
  ],
  [
    "Not started: jq is not installed on this computer",
    held({ reason: "command", commands: ["jq"] }),
  ],
  [
    "Not started: API_KEY and TOKEN cannot be read",
    held({ reason: "secret", secrets: ["API_KEY", "TOKEN"] }),
  ],
  [
    "Not started: sign in to linear",
    held({ reason: "sign-in", servers: ["linear"] }),
  ],
  [
    "Not started: The disk is full",
    held({ reason: "error", problem: "The disk is full" }),
  ],
  ["Queued", { status: "queued", trigger: "event" }],
  [
    "Skipped: what the tool found does not fit the flow. Check what fills its inputs.",
    { status: "skipped", skipReason: "unfit" },
  ],
  ["Skipped by you", { status: "skipped", skipReason: "by-you" }],
  [
    "Skipped by you: fetch.sh changed",
    {
      ...held({ scripts: [{ script: FETCH, reason: "changed" }] }),
      status: "skipped",
      skipReason: "by-you",
    },
  ],
  [
    "Skipped: the last run was still working",
    { status: "skipped", skipReason: "still-working" },
  ],
  [
    "Skipped: a newer run took its place",
    { status: "skipped", skipReason: "replaced" },
  ],
];

describe("the text of a run in the history", () => {
  it.each(TEXTS)("%s", (text, changes) => {
    expect(occurrenceText(occurrence(changes))).toBe(text);
  });
});

describe("the last run in the list", () => {
  it("gives the time of a run done today, and the day alone of an older one", () => {
    const today = new Date(2026, 11, 26, 7, 0).toISOString();
    const older = new Date(2026, 11, 1, 5, 0).toISOString();
    expect(lastRunText(occurrence({ namedAt: today }), NOW)).toBe(
      "Today 07:00",
    );
    expect(lastRunText(occurrence({ namedAt: older }), NOW)).toBe("Tue 1 Dec");
  });

  it.each([
    ["Yesterday, waits for you", { status: "waiting" }],
    ["Yesterday, failed", { status: "failed" }],
    ["Yesterday, needs approval", held({})],
  ] satisfies [string, Partial<Occurrence>][])("%s", (text, changes) => {
    expect(lastRunText(occurrence(changes), NOW)).toBe(text);
  });
});

it("marks what waits for the user apart from what failed and what passed", () => {
  const marks = (
    ["waiting", "held", "failed", "missed", "done", "working"] as const
  ).map((status) => occurrenceMark({ status }));
  expect(marks).toEqual([
    "asks",
    "asks",
    "failed",
    "passed",
    "done",
    "working",
  ]);
});
