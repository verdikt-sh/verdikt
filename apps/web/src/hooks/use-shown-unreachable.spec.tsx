import type { ServerLink } from "@repo/sdk";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useShownUnreachable } from "~/hooks/use-shown-unreachable";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function renderLink(link: ServerLink | null) {
  return renderHook(({ current }) => useShownUnreachable(current), {
    initialProps: { current: link },
  });
}

function elapse(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

it("shows a link lost while mounted only once it stayed lost for 2 s", () => {
  const { result, rerender } = renderLink("reachable");

  rerender({ current: "unreachable" });
  elapse(1999);
  expect(result.current).toBe(false);

  elapse(1);
  expect(result.current).toBe(true);
});

it("shows nothing when the link comes back within 2 s", () => {
  const { result, rerender } = renderLink("reachable");

  rerender({ current: "unreachable" });
  elapse(1500);
  rerender({ current: "reachable" });
  elapse(5000);

  expect(result.current).toBe(false);
});

it("shows a link already lost when it mounts at once", () => {
  const { result } = renderLink("unreachable");

  expect(result.current).toBe(true);
});

it("shows at once a lost link it learns of once the connection is known", () => {
  const { result, rerender } = renderLink(null);

  rerender({ current: "unreachable" });

  expect(result.current).toBe(true);
});

it("hides at once when the link comes back", () => {
  const { result, rerender } = renderLink("unreachable");

  rerender({ current: "reachable" });

  expect(result.current).toBe(false);
});

it.each([null, "unchecked"] as const)(
  "shows nothing while the link is %s",
  (link) => {
    const { result } = renderLink(link);
    elapse(5000);

    expect(result.current).toBe(false);
  },
);
