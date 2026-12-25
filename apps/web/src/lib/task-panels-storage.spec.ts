import { type TaskPanel, taskPanelSchema } from "@repo/sdk/task-panel";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  flushTaskPanels,
  readTaskPanels,
  writeTaskPanels,
} from "~/lib/task-panels-storage";

const KEY = "verdikt:task-panels";

class RefusingStorage {
  public getItem(): string | null {
    throw new DOMException("denied", "SecurityError");
  }

  public setItem(): void {
    throw new DOMException("full", "QuotaExceededError");
  }

  public removeItem(): void {
    throw new DOMException("denied", "SecurityError");
  }
}

function panelOf(taskId: string, savedAt: number): TaskPanel {
  return {
    taskId,
    tabs: [
      {
        path: "plan.md",
        view: "source",
        at: null,
        lines: "3-9",
        scroll: null,
        thread: null,
      },
    ],
    active: "plan.md",
    full: false,
    dw: 700,
    search: null,
    viewPosition: 640,
    lastSessionId: null,
    savedAt,
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  flushTaskPanels();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reads no panel when nothing was written", () => {
  expect(readTaskPanels()).toEqual({ panels: [], sent: {} });
});

it("writes the panels a moment after the last change, under its own key, and reads them back", () => {
  writeTaskPanels({ panels: [panelOf("one", 1)], sent: {} });
  writeTaskPanels({ panels: [panelOf("one", 2)], sent: { one: 1 } });
  expect(localStorage.getItem(KEY)).toBeNull();

  vi.advanceTimersByTime(400);

  expect(readTaskPanels()).toEqual({
    panels: [panelOf("one", 2)],
    sent: { one: 1 },
  });
});

it("reads a panel written before the task view's place was kept, with the view at the top", () => {
  const { viewPosition: _dropped, ...older } = panelOf("one", 1);
  localStorage.setItem(KEY, JSON.stringify({ panels: [older], sent: {} }));

  expect(readTaskPanels().panels).toEqual([
    { ...panelOf("one", 1), viewPosition: null },
  ]);
});

it("writes at once what is waiting when flushed", () => {
  writeTaskPanels({ panels: [panelOf("one", 1)], sent: {} });

  flushTaskPanels();

  expect(readTaskPanels().panels).toEqual([panelOf("one", 1)]);
});

it("keeps only the fifty panels saved last", () => {
  const panels = Array.from({ length: 52 }, (_, index) =>
    panelOf(`task-${String(index)}`, index),
  );

  writeTaskPanels({ panels, sent: { "task-0": 0, "task-51": 51 } });
  flushTaskPanels();

  const read = readTaskPanels();
  expect(read.panels).toHaveLength(50);
  expect(read.panels.map((panel) => panel.taskId)).not.toContain("task-0");
  expect(read.panels.map((panel) => panel.taskId)).not.toContain("task-1");
  expect(read.sent).toEqual({ "task-51": 51 });
});

it("skips a stored panel it cannot read and keeps the others", () => {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      panels: [panelOf("one", 1), { taskId: "two", tabs: "plan.md" }],
      sent: { one: 1, two: "soon" },
    }),
  );

  expect(readTaskPanels()).toEqual({
    panels: [panelOf("one", 1)],
    sent: { one: 1 },
  });
});

it("reads no panel from what is not JSON", () => {
  localStorage.setItem(KEY, "{");

  expect(readTaskPanels()).toEqual({ panels: [], sent: {} });
});

it("reads no panel and throws nothing when the storage cannot be used", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writeTaskPanels({ panels: [panelOf("one", 1)], sent: {} });
    flushTaskPanels();
  }).not.toThrow();
  expect(readTaskPanels()).toEqual({ panels: [], sent: {} });
});

it("writes the panels at once when the page is hidden, as when the app quits", () => {
  writeTaskPanels({ panels: [panelOf("one", 1)], sent: {} });

  globalThis.dispatchEvent(new Event("pagehide"));

  expect(readTaskPanels().panels).toEqual([panelOf("one", 1)]);
});

const SCROLL = { x: 0, y: 12.5, fingerprint: "a1" };

function withTab(change: object): object {
  const panel = panelOf("one", 1);
  return { ...panel, tabs: panel.tabs.map((tab) => ({ ...tab, ...change })) };
}

function withPanel(change: object): object {
  return { ...panelOf("one", 1), ...change };
}

it.each<[string, unknown]>([
  ["a whole panel", panelOf("one", 1)],
  ["no tab", withPanel({ tabs: [] })],
  ["every field that may be null", withPanel({ active: null, dw: null })],
  ["a kept scroll", withTab({ scroll: SCROLL })],
  ["a tab with no view", withTab({ view: null })],
  ["null", null],
  ["a list", []],
  ["a text", "panel"],
  ["a missing field", { taskId: "one" }],
  ["an unknown field", withPanel({ extra: true })],
  ["an empty task", withPanel({ taskId: "" })],
  ["a task that is no text", withPanel({ taskId: 1 })],
  ["an active tab that is no text", withPanel({ active: 1 })],
  ["a full that is no boolean", withPanel({ full: null })],
  ["a width that is no number", withPanel({ dw: "700" })],
  ["a search that is no text", withPanel({ search: false })],
  ["a view above its top", withPanel({ viewPosition: -1 })],
  ["a last session that is no text", withPanel({ lastSessionId: 3 })],
  ["a date before 1970", withPanel({ savedAt: -1 })],
  ["a date with a fraction", withPanel({ savedAt: 1.5 })],
  ["a tab that is no object", withPanel({ tabs: ["plan.md"] })],
  ["a tab with an empty path", withTab({ path: "" })],
  ["a tab with the longest path", withTab({ path: "a".repeat(1024) })],
  ["a tab with a path too long", withTab({ path: "a".repeat(1025) })],
  ["a tab with an unknown view", withTab({ view: "diff" })],
  ["a tab with an unknown field", withTab({ extra: true })],
  ["a tab whose place is no text", withTab({ at: 4 })],
  ["a tab whose lines are no text", withTab({ lines: 4 })],
  ["a tab whose thread is no text", withTab({ thread: 4 })],
  ["a scroll with no fingerprint", withTab({ scroll: { x: 0, y: 0 } })],
  ["a scroll that is no number", withTab({ scroll: { ...SCROLL, y: null } })],
])("reads %s as the contract does", (_, entry) => {
  localStorage.setItem(KEY, JSON.stringify({ panels: [entry], sent: {} }));

  const read = taskPanelSchema.safeParse(entry);

  expect(readTaskPanels().panels).toEqual(read.success ? [read.data] : []);
});
