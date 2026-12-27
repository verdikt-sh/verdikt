import { beforeEach, expect, it } from "vitest";

import {
  readGroupsFolded,
  writeGroupsFolded,
} from "~/features/sidebar/lib/groups-folded";

beforeEach(() => {
  localStorage.clear();
});

it("keeps the folds of groups and automations, not those of tasks", () => {
  writeGroupsFolded(new Set(["label:tasks", "automation:a", "task:b"]));

  expect(readGroupsFolded()).toEqual(["label:tasks", "automation:a"]);
});

it("keeps the two hundred latest folds", () => {
  const keys = Array.from({ length: 201 }, (_, at) => `automation:${at}`);
  writeGroupsFolded(new Set(keys));

  expect(readGroupsFolded()).toEqual(keys.slice(1));
});

it.each(["not json", "{}", "null"])("starts unfolded from %s", (kept) => {
  localStorage.setItem("verdikt:sidebar-folded", kept);

  expect(readGroupsFolded()).toEqual([]);
});
