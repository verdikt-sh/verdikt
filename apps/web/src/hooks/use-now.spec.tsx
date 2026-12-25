import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useNow } from "~/hooks/use-now";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-11-21T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

it("gives the current time, the same one on every render", () => {
  const { result, rerender } = renderHook(() => useNow());
  const first = result.current;

  vi.setSystemTime(new Date("2026-11-21T09:00:20.000Z"));
  rerender();

  expect(first.toISOString()).toBe("2026-11-21T09:00:00.000Z");
  expect(result.current).toBe(first);
});

it("moves on every minute", () => {
  const { result } = renderHook(() => useNow());

  act(() => {
    vi.advanceTimersByTime(60_000);
  });

  expect(result.current.toISOString()).toBe("2026-11-21T09:01:00.000Z");
});

it("gives the current time to a reader that mounts after a long while", () => {
  renderHook(() => useNow()).unmount();
  vi.setSystemTime(new Date("2026-11-21T12:00:00.000Z"));

  const { result } = renderHook(() => useNow());

  expect(result.current.toISOString()).toBe("2026-11-21T12:00:00.000Z");
});
