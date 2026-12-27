import { beforeEach, expect, it } from "vitest";

import { readStepsFolded, writeStepsFolded } from "~/lib/run-steps-storage";

beforeEach(() => {
  localStorage.clear();
});

it("keeps the tasks whose steps were folded, until they are opened again", () => {
  writeStepsFolded("a", true);
  writeStepsFolded("b", true);
  writeStepsFolded("a", false);

  expect(readStepsFolded("a")).toBe(false);
  expect(readStepsFolded("b")).toBe(true);
});

it("keeps the fifty latest", () => {
  for (let at = 0; at <= 50; at += 1) writeStepsFolded(`task-${at}`, true);

  expect(readStepsFolded("task-0")).toBe(false);
  expect(readStepsFolded("task-1")).toBe(true);
});

it.each(["not json", "{}", "null"])("reads nothing folded in %s", (kept) => {
  localStorage.setItem("verdikt:run-steps-folded", kept);

  expect(readStepsFolded("a")).toBe(false);
});
