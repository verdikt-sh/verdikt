import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useColorScheme } from "~/hooks/use-color-scheme";

afterEach(() => {
  document.documentElement.classList.remove("dark");
  vi.restoreAllMocks();
});

it("reads the scheme from the class the page holds", () => {
  document.documentElement.classList.add("dark");

  const { result } = renderHook(() => useColorScheme());

  expect(result.current).toBe("dark");
});

it("follows the class when the theme changes", async () => {
  const { result } = renderHook(() => useColorScheme());
  expect(result.current).toBe("light");

  act(() => {
    document.documentElement.classList.add("dark");
  });
  await waitFor(() => {
    expect(result.current).toBe("dark");
  });

  act(() => {
    document.documentElement.classList.remove("dark");
  });
  await waitFor(() => {
    expect(result.current).toBe("light");
  });
});

it("stops watching the class once unmounted", () => {
  const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
  const { unmount } = renderHook(() => useColorScheme());

  unmount();

  expect(disconnect).toHaveBeenCalledTimes(1);
});
