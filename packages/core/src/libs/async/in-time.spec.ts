import { inTime } from "@repo/core/libs/async/in-time";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("gives what the work gives when it is in time", async () => {
  await expect(inTime(Promise.resolve("Ada"), 500)).resolves.toBe("Ada");
  expect(vi.getTimerCount()).toBe(0);
});

it("gives nothing once the wait is over", async () => {
  const given = inTime(new Promise<string>(() => undefined), 500);

  await vi.advanceTimersByTimeAsync(500);

  await expect(given).resolves.toBeNull();
});

it("tells the failure of the work", async () => {
  await expect(inTime(Promise.reject(new Error("no")), 500)).rejects.toThrow(
    "no",
  );
  expect(vi.getTimerCount()).toBe(0);
});
