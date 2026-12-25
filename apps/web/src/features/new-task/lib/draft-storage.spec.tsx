import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { readDraft, writeDraft } from "~/features/new-task/lib/draft-storage";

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
  expect(readDraft()).toBe("");
});

it("reads back the draft it wrote, as typed, under its own key", () => {
  writeDraft("Fix the login\n\nIt fails on Safari. ");

  expect(readDraft()).toBe("Fix the login\n\nIt fails on Safari. ");
  expect(localStorage.getItem("verdikt:new-task-draft")).toBe(
    "Fix the login\n\nIt fails on Safari. ",
  );
});

it("leaves nothing behind once the draft is emptied", () => {
  writeDraft("Fix the login");

  writeDraft("");

  expect(readDraft()).toBe("");
  expect(localStorage.getItem("verdikt:new-task-draft")).toBeNull();
});

it("reads an empty draft and throws nothing when the storage cannot be used", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writeDraft("Fix the login");
  }).not.toThrow();
  expect(() => {
    writeDraft("");
  }).not.toThrow();
  expect(readDraft()).toBe("");
});
