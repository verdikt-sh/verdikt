import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useScrollEdges } from "~/features/reader/hooks/use-scroll-edges";

const resized: (() => void)[] = [];
let box = { scrollLeft: 0, scrollWidth: 300, clientWidth: 300 };
let commits = 0;

class FakeResizeObserver {
  public constructor(callback: () => void) {
    resized.push(callback);
  }

  public observe(): void {
    return undefined;
  }

  public disconnect(): void {
    return undefined;
  }
}

function Probe() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const { start, end } = useScrollEdges(element);
  commits += 1;
  return (
    <div ref={setElement} data-testid="strip">
      {`${start ? "start" : "-"} ${end ? "end" : "-"}`}
    </div>
  );
}

function resizeTo(next: Partial<typeof box>): void {
  box = { ...box, ...next };
  act(() => {
    for (const notify of resized) notify();
  });
}

beforeEach(() => {
  resized.length = 0;
  commits = 0;
  box = { scrollLeft: 0, scrollWidth: 300, clientWidth: 300 };
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  for (const key of ["scrollLeft", "scrollWidth", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, key, "get").mockImplementation(
      () => box[key],
    );
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("hides no edge while everything fits", () => {
  render(<Probe />);

  expect(screen.getByTestId("strip")).toHaveTextContent("- -");
});

it("marks the end once the strip grows past its width, then the start once it scrolls", () => {
  render(<Probe />);

  resizeTo({ scrollWidth: 500 });
  expect(screen.getByTestId("strip")).toHaveTextContent("- end");

  box = { ...box, scrollLeft: 100 };
  act(() => {
    screen.getByTestId("strip").dispatchEvent(new Event("scroll"));
  });
  expect(screen.getByTestId("strip")).toHaveTextContent("start end");

  box = { ...box, scrollLeft: 200 };
  act(() => {
    screen.getByTestId("strip").dispatchEvent(new Event("scroll"));
  });
  expect(screen.getByTestId("strip")).toHaveTextContent("start -");
});

it("renders again only when an edge changes", () => {
  render(<Probe />);
  resizeTo({ scrollWidth: 500 });
  const before = commits;

  resizeTo({ scrollWidth: 520 });
  resizeTo({ scrollWidth: 540 });

  expect(commits).toBe(before);
});
