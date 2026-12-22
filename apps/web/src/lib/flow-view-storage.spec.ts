import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { readFlowView, writeFlowView } from "~/lib/flow-view-storage";

const TASK = "0190a4c0-0000-7000-8000-0000000000aa";
const OTHER = "0190a4c0-0000-7000-8000-0000000000bb";

class RefusingStorage {
  public getItem(): string | null {
    throw new DOMException("denied", "SecurityError");
  }

  public setItem(): void {
    throw new DOMException("full", "QuotaExceededError");
  }
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads the list for a task whose view was never picked", () => {
  expect(readFlowView(TASK)).toBe("list");
});

it("keeps the view of each task apart", () => {
  writeFlowView(TASK, "graph");

  expect(readFlowView(TASK)).toBe("graph");
  expect(readFlowView(OTHER)).toBe("list");

  writeFlowView(TASK, "list");
  expect(readFlowView(TASK)).toBe("list");
});

it("keeps the views of the last fifty tasks only", () => {
  const tasks = Array.from({ length: 51 }, (_, index) => `task-${index}`);
  for (const task of tasks) writeFlowView(task, "graph");

  expect(readFlowView("task-0")).toBe("list");
  expect(readFlowView("task-1")).toBe("graph");
  expect(readFlowView("task-50")).toBe("graph");
});

it("reads the list when the storage holds something it does not know", () => {
  localStorage.setItem("verdikt:flow-views", '{"oops":true}');
  expect(readFlowView(TASK)).toBe("list");

  localStorage.setItem("verdikt:flow-views", `[["${TASK}","board"]]`);
  expect(readFlowView(TASK)).toBe("list");

  localStorage.setItem("verdikt:flow-views", "not json");
  expect(readFlowView(TASK)).toBe("list");
});

it("reads the list and writes nothing when the storage refuses", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writeFlowView(TASK, "graph");
  }).not.toThrow();
  expect(readFlowView(TASK)).toBe("list");
});
