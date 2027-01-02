import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { readDraft, writeDraft } from "~/features/new-task/lib/draft-storage";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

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

it("reads an empty draft when nothing was written", () => {
  expect(readDraft(null)).toBe("");
});

it("reads back the draft it wrote, as typed, under its own key", () => {
  writeDraft(null, "Fix the login\n\nIt fails on Safari. ");

  expect(readDraft(null)).toBe("Fix the login\n\nIt fails on Safari. ");
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Fix the login\n\nIt fails on Safari. ",
  );
});

it("keeps one draft for each space", () => {
  writeDraft(null, "Fix the login");
  writeDraft(NORTHWIND, "Dark mode");

  expect(readDraft(null)).toBe("Fix the login");
  expect(readDraft(NORTHWIND)).toBe("Dark mode");
  expect(localStorage.getItem(`verdikt:new-task-draft:${NORTHWIND}`)).toBe(
    "Dark mode",
  );
});

it("reads a draft an older version kept for every space until a draft is written", () => {
  localStorage.setItem("verdikt:new-task-draft", "Fix the login");

  expect(readDraft(NORTHWIND)).toBe("Fix the login");

  writeDraft(NORTHWIND, "Fix the login page");

  expect(localStorage.getItem("verdikt:new-task-draft")).toBeNull();
  expect(readDraft(null)).toBe("");
});

it("leaves nothing behind once the draft is emptied", () => {
  writeDraft(null, "Fix the login");

  writeDraft(null, "");

  expect(readDraft(null)).toBe("");
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBeNull();
});

it("reads an empty draft and throws nothing when the storage cannot be used", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writeDraft(null, "Fix the login");
  }).not.toThrow();
  expect(() => {
    writeDraft(null, "");
  }).not.toThrow();
  expect(readDraft(null)).toBe("");
});
