import type { TabMemory } from "@repo/sdk/task-panel";
import { beforeEach, expect, it, vi } from "vitest";

import { resetStores } from "~/__tests__/resettable-stores";
import {
  rememberClosedTab,
  takeLastClosedTab,
} from "~/features/reader/stores/closed-tabs";

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

function closed(path: string) {
  const tab: TabMemory = {
    path,
    view: null,
    at: null,
    lines: null,
    scroll: null,
    thread: null,
  };
  return { tab, index: 0 };
}

function close(taskId: string, ...paths: string[]): void {
  for (const path of paths) rememberClosedTab(taskId, closed(path));
}

function takeAll(taskId: string, open: readonly string[] = []): string[] {
  const taken: string[] = [];
  for (
    let last = takeLastClosedTab(taskId, open);
    last !== null;
    last = takeLastClosedTab(taskId, open)
  ) {
    taken.push(last.tab.path);
  }
  return taken;
}

beforeEach(resetStores);

it("gives back the closed tabs of a task, the last closed first, and never another task's", () => {
  close("one", "a.md", "b.md");
  close("two", "c.md");

  expect(takeAll("one")).toEqual(["b.md", "a.md"]);
  expect(takeAll("two")).toEqual(["c.md"]);
});

it("passes over the tabs that are open again", () => {
  close("one", "a.md", "b.md");

  expect(takeAll("one", ["b.md"])).toEqual(["a.md"]);
});

it("holds a tab closed twice once, at its last close", () => {
  close("one", "a.md", "b.md", "a.md");

  expect(takeAll("one")).toEqual(["a.md", "b.md"]);
});

it("remembers 20 closed tabs of a task at most, forgetting the oldest", () => {
  close("one", ...Array.from({ length: 21 }, (_, at) => `${String(at)}.md`));

  const taken = takeAll("one");
  expect(taken).toHaveLength(20);
  expect(taken.at(-1)).toBe("1.md");
});
