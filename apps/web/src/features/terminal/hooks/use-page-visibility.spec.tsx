import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { usePageVisibility } from "~/features/terminal/hooks/use-page-visibility";

function pretendThePageIs(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("follows the page as the window hides and shows again", () => {
  const { result } = renderHook(() => usePageVisibility());
  expect(result.current).toBe(true);

  act(() => {
    pretendThePageIs("hidden");
  });
  expect(result.current).toBe(false);

  act(() => {
    pretendThePageIs("visible");
  });
  expect(result.current).toBe(true);
});
