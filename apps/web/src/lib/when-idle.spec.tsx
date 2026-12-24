import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { whenIdle } from "~/lib/when-idle";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("runs once the browser is idle", () => {
  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (callback: () => void) => {
    idle.push(callback);
    return idle.length;
  });
  const run = vi.fn();

  whenIdle(run);
  expect(run).not.toHaveBeenCalled();
  idle.forEach((callback) => {
    callback();
  });

  expect(run).toHaveBeenCalledOnce();
});

it("cancels the idle callback it asked for", () => {
  const cancelIdleCallback = vi.fn();
  vi.stubGlobal("requestIdleCallback", () => 7);
  vi.stubGlobal("cancelIdleCallback", cancelIdleCallback);

  whenIdle(vi.fn())();

  expect(cancelIdleCallback).toHaveBeenCalledExactlyOnceWith(7);
});

it("runs after a second where the browser has no idle callback", () => {
  vi.stubGlobal("requestIdleCallback", undefined);
  const run = vi.fn();

  whenIdle(run);
  vi.advanceTimersByTime(999);
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);

  expect(run).toHaveBeenCalledOnce();
});

it("does not run once cancelled where the browser has no idle callback", () => {
  vi.stubGlobal("requestIdleCallback", undefined);
  const run = vi.fn();

  whenIdle(run)();
  vi.advanceTimersByTime(1000);

  expect(run).not.toHaveBeenCalled();
});
