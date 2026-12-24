import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useWindowFocus } from "~/features/server/hooks/use-window-focus";

it("calls back each time the window comes to the front", () => {
  const onFocus = vi.fn();
  renderHook(() => {
    useWindowFocus(onFocus);
  });

  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("focus"));

  expect(onFocus).toHaveBeenCalledTimes(2);
});

it("calls the latest callback it was given", () => {
  const first = vi.fn();
  const second = vi.fn();
  const { rerender } = renderHook(
    ({ onFocus }) => {
      useWindowFocus(onFocus);
    },
    { initialProps: { onFocus: first } },
  );

  rerender({ onFocus: second });
  window.dispatchEvent(new Event("focus"));

  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
});

it("stops listening once unmounted", () => {
  const onFocus = vi.fn();
  const { unmount } = renderHook(() => {
    useWindowFocus(onFocus);
  });

  unmount();
  window.dispatchEvent(new Event("focus"));

  expect(onFocus).not.toHaveBeenCalled();
});
