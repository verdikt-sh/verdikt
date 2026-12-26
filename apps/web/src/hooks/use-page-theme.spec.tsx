import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { usePageTheme } from "~/hooks/use-page-theme";

afterEach(() => {
  document.documentElement.classList.remove("dark");
  delete document.documentElement.dataset.darkTheme;
  delete document.documentElement.dataset.lightTheme;
  vi.restoreAllMocks();
});

it("reads Light or Dark from the class the page holds", () => {
  document.documentElement.classList.add("dark");

  const { result } = renderHook(() => usePageTheme());

  expect(result.current).toBe("dark");
});

it("follows the class when the theme changes", async () => {
  const { result } = renderHook(() => usePageTheme());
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

it("names the theme the page shows, and follows one picked in the same mode", async () => {
  document.documentElement.classList.add("dark");
  document.documentElement.dataset.lightTheme = "paper";
  document.documentElement.dataset.darkTheme = "nord";
  const { result } = renderHook(() => usePageTheme());
  expect(result.current).toBe("nord");

  act(() => {
    document.documentElement.dataset.darkTheme = "ember";
  });

  await waitFor(() => {
    expect(result.current).toBe("ember");
  });
});

it("stops watching the class once unmounted", () => {
  const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
  const { unmount } = renderHook(() => usePageTheme());

  unmount();

  expect(disconnect).toHaveBeenCalledTimes(1);
});
