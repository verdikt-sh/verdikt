import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useWidthAtLeast } from "~/hooks/use-width-at-least";

const resized: (() => void)[] = [];
let width = 0;
let reads = 0;
let commits = 0;

class FakeResizeObserver {
  public constructor(callback: () => void) {
    resized.push(callback);
  }

  public observe(): void {
    return undefined;
  }

  public unobserve(): void {
    return undefined;
  }

  public disconnect(): void {
    return undefined;
  }
}

function Probe({ min }: { min: number; tick?: number }) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const wide = useWidthAtLeast(element, min);
  commits += 1;
  return (
    <div ref={setElement} data-testid="reader">
      {wide ? "wide" : "narrow"}
    </div>
  );
}

function Detached() {
  return useWidthAtLeast(null, 720) ? "wide" : "narrow";
}

function resizeTo(next: number): void {
  width = next;
  act(() => {
    for (const notify of resized) notify();
  });
}

beforeEach(() => {
  resized.length = 0;
  commits = 0;
  reads = 0;
  width = 0;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => {
      reads += 1;
      return width;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("is false under the threshold and true from it", () => {
  width = 719;
  render(<Probe min={720} />);
  expect(screen.getByTestId("reader")).toHaveTextContent("narrow");

  resizeTo(720);

  expect(screen.getByTestId("reader")).toHaveTextContent("wide");
});

it("renders only when the width crosses the threshold", () => {
  width = 800;
  render(<Probe min={720} />);
  const settled = commits;

  resizeTo(900);
  resizeTo(760);

  expect(commits).toBe(settled);

  resizeTo(700);

  expect(commits).toBe(settled + 1);
  expect(screen.getByTestId("reader")).toHaveTextContent("narrow");

  resizeTo(690);
  resizeTo(720);

  expect(commits).toBe(settled + 2);
  expect(screen.getByTestId("reader")).toHaveTextContent("wide");
});

it("is false without an element", () => {
  width = 2000;
  render(<Detached />);
  expect(screen.getByText("narrow")).toBeInTheDocument();
});

it("reads no layout and keeps its observer when the reader re-renders without a resize", () => {
  width = 800;
  const { rerender } = render(<Probe min={720} tick={0} />);
  const observers = resized.length;
  const settled = reads;

  rerender(<Probe min={720} tick={1} />);
  rerender(<Probe min={720} tick={2} />);

  expect(reads).toBe(settled);
  expect(resized).toHaveLength(observers);
  expect(screen.getByTestId("reader")).toHaveTextContent("wide");
});
