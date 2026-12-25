import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  readSessionDrafts,
  withSessionDraft,
  writeSessionDrafts,
} from "~/features/new-task/lib/session-draft-storage";

const KEY = "verdikt:new-session-drafts";
const KEPT_SESSION_DRAFTS = 50;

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

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("reads no draft when nothing was written", () => {
  expect(readSessionDrafts()).toEqual(new Map());
});

it("reads back each task's draft, as typed, under its own key", () => {
  writeSessionDrafts(
    new Map([
      ["task-a", "Add a test\n\nfor the expiry "],
      ["task-b", "Dark mode"],
    ]),
  );

  expect(readSessionDrafts()).toEqual(
    new Map([
      ["task-a", "Add a test\n\nfor the expiry "],
      ["task-b", "Dark mode"],
    ]),
  );
  expect(localStorage.getItem(KEY)).not.toBeNull();
});

it("leaves nothing behind once every draft is emptied", () => {
  writeSessionDrafts(new Map([["task-a", "Add a test"]]));

  writeSessionDrafts(new Map());

  expect(localStorage.getItem(KEY)).toBeNull();
});

it("reads what it can of a stored value it did not write, and nothing of one it cannot read", () => {
  localStorage.setItem(
    KEY,
    JSON.stringify([["task-a", "Add a test"], ["task-b"], 3, ["task-c", ""]]),
  );
  expect(readSessionDrafts()).toEqual(new Map([["task-a", "Add a test"]]));

  localStorage.setItem(KEY, "{not json");
  expect(readSessionDrafts()).toEqual(new Map());

  localStorage.setItem(KEY, JSON.stringify({ "task-a": "Add a test" }));
  expect(readSessionDrafts()).toEqual(new Map());
});

it("reads no draft and throws nothing when the storage cannot be used", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writeSessionDrafts(new Map([["task-a", "Add a test"]]));
  }).not.toThrow();
  expect(() => {
    writeSessionDrafts(new Map());
  }).not.toThrow();
  expect(readSessionDrafts()).toEqual(new Map());
});

it("keeps the draft typed last at the end, and drops a task's draft once emptied", () => {
  const drafts = new Map([
    ["task-a", "Add a test"],
    ["task-b", "Dark mode"],
  ]);

  expect([
    ...withSessionDraft(drafts, { taskId: "task-a", text: "Add a tes" }),
  ]).toEqual([
    ["task-b", "Dark mode"],
    ["task-a", "Add a tes"],
  ]);
  expect([...withSessionDraft(drafts, { taskId: "task-b", text: "" })]).toEqual(
    [["task-a", "Add a test"]],
  );
});

it(`keeps the drafts of the ${KEPT_SESSION_DRAFTS} tasks typed in last`, () => {
  let drafts: ReadonlyMap<string, string> = new Map();
  for (let index = 0; index <= KEPT_SESSION_DRAFTS; index += 1) {
    drafts = withSessionDraft(drafts, {
      taskId: `task-${index}`,
      text: `draft ${index}`,
    });
  }

  expect(drafts.size).toBe(KEPT_SESSION_DRAFTS);
  expect(drafts.has("task-0")).toBe(false);
  expect(drafts.get(`task-${KEPT_SESSION_DRAFTS}`)).toBe(
    `draft ${KEPT_SESSION_DRAFTS}`,
  );

  writeSessionDrafts(new Map([...drafts, ["task-extra", "one too many"]]));
  expect(readSessionDrafts().size).toBe(KEPT_SESSION_DRAFTS);
  expect(readSessionDrafts().has("task-1")).toBe(false);
});
