import { expect, it } from "vitest";

import { keepStepOf } from "~/features/settings/lib/keep-options";

it.each([
  ["run-code", "null", "30", "ask-deletion"],
  ["run-code", "90", "365", "apply"],
  ["run-code", "30", "null", "apply"],
  ["backups", "3", "1", "ask-deletion"],
  ["backups", "1", "3", "apply"],
  ["session-events", "null", "90", "ask-deletion"],
  ["session-events", "30", "null", "ask-deletion"],
  ["session-events", "30", "90", "apply"],
  ["conversations", "null", "0", "ask-move"],
  ["conversations", "0", "30", "ask-move"],
  ["conversations", "30", "null", "apply"],
  ["documentDays", "7", "1", "apply"],
  ["ahead", "small", "none", "apply"],
] as const)("changes %s from %s to %s: %s", (name, from, to, step) => {
  expect(keepStepOf(name, { from, to })).toBe(step);
});
