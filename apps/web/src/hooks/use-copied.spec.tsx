import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useCopied } from "~/hooks/use-copied";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("says copied for 1.4 s after the last copy", () => {
  const { result } = renderHook(() => useCopied());

  expect(result.current.copied).toBe(false);
  act(() => {
    result.current.markCopied();
  });
  expect(result.current.copied).toBe(true);
  act(() => {
    vi.advanceTimersByTime(1000);
    result.current.markCopied();
  });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(result.current.copied).toBe(true);
  act(() => {
    vi.advanceTimersByTime(400);
  });

  expect(result.current.copied).toBe(false);
});
