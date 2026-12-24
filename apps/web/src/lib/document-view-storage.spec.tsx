import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  readDocumentView,
  writeDocumentView,
} from "~/lib/document-view-storage";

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

it("reads the grid when no view was picked", () => {
  expect(readDocumentView()).toBe("grid");
});

it("reads back the view it wrote", () => {
  writeDocumentView("list");
  expect(readDocumentView()).toBe("list");

  writeDocumentView("grid");
  expect(readDocumentView()).toBe("grid");
});

it("reads the grid when the storage holds a view it does not know", () => {
  localStorage.setItem("verdikt:document-view", "board");

  expect(readDocumentView()).toBe("grid");
});

it("reads the grid and throws nothing when the storage cannot be used", () => {
  vi.stubGlobal("localStorage", new RefusingStorage());

  expect(() => {
    writeDocumentView("list");
  }).not.toThrow();
  expect(readDocumentView()).toBe("grid");
});
