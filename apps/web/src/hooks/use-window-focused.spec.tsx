import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useWindowFocused } from "~/hooks/use-window-focused";

function fire(target: EventTarget, type: string): void {
  act(() => {
    target.dispatchEvent(new Event(type));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  fire(window, "focus");
});

it("is true while the window has the focus and the page is visible", () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const { result } = renderHook(() => useWindowFocused());

  expect(result.current).toBe(true);
});

it("follows the window losing the focus and getting it back", () => {
  const { result } = renderHook(() => useWindowFocused());

  fire(window, "blur");
  expect(result.current).toBe(false);

  fire(window, "focus");
  expect(result.current).toBe(true);
});

it("is false while the page is hidden, even with the focus", () => {
  const { result } = renderHook(() => useWindowFocused());
  fire(window, "focus");
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");

  fire(document, "visibilitychange");
  expect(result.current).toBe(false);

  visibility.mockReturnValue("visible");
  fire(document, "visibilitychange");
  expect(result.current).toBe(true);
});
