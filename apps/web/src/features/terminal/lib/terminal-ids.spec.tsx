import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  forgetTerminal,
  readTerminals,
  rememberTerminal,
} from "~/features/terminal/lib/terminal-ids";

const TASK = "0190a3c2-7b1e-7c00-8000-000000000001";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-000000000002";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("remembers no terminal at first", () => {
  expect(readTerminals()).toEqual([]);
});

it("remembers each terminal once, with its place, in the order they opened", () => {
  rememberTerminal("t1", OTHER_TASK);
  rememberTerminal("t2", TASK);
  rememberTerminal("t1", TASK);

  expect(readTerminals()).toEqual([
    { terminalId: "t1", place: OTHER_TASK },
    { terminalId: "t2", place: TASK },
  ]);
});

it("forgets a terminal and keeps the others", () => {
  rememberTerminal("t1", OTHER_TASK);
  rememberTerminal("t2", TASK);

  forgetTerminal("t1");

  expect(readTerminals()).toEqual([{ terminalId: "t2", place: TASK }]);
});

it("keeps the terminals for the next page of the same window", async () => {
  rememberTerminal("t1", TASK);

  vi.resetModules();
  const next = await import("~/features/terminal/lib/terminal-ids");

  expect(next.readTerminals()).toEqual([{ terminalId: "t1", place: TASK }]);
});

it("reads no terminal when the storage holds something else", () => {
  for (const stored of [
    "not json",
    '["t1","t2"]',
    '{"t1":true}',
    '["t1", 2]',
    '[{"terminalId":"t1"}]',
    "[null]",
  ]) {
    sessionStorage.setItem("verdikt:terminal-ids", stored);

    expect(readTerminals()).toEqual([]);
  }
});

it("reads no terminal and throws nothing when the storage cannot be used", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });

  expect(() => {
    rememberTerminal("t1", OTHER_TASK);
    forgetTerminal("t1");
  }).not.toThrow();
  expect(readTerminals()).toEqual([]);
});
