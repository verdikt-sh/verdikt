import type { TaskPanel } from "@repo/sdk/task-panel";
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
