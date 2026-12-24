import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useZoomPan } from "~/hooks/use-zoom-pan";

const observers = vi.hoisted(() => ({
  live: new Set<() => void>(),
}));

const size = { width: 1112, height: 312 };

class WatchingResizeObserver {
  private readonly callback: () => void;

  public constructor(callback: () => void) {
    this.callback = callback;
  }

  public observe(): void {
    observers.live.add(this.callback);
  }

  public disconnect(): void {
    observers.live.delete(this.callback);
  }
}

function Zoomed({
  enabled = true,
  drawing = { width: 500, height: 100 },
  wheel,
  largestFit,
  besideList,
}: {
  enabled?: boolean;
  drawing?: { width: number; height: number } | null;
  wheel?: "zooms" | "zooms-with-a-modifier" | "pans";
  largestFit?: number;
  besideList?: boolean;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const keys = useRef<HTMLDivElement>(null);
  const level = useRef<HTMLSpanElement>(null);
  const zoom = useZoomPan(
    { canvas, layer, keys, level },
    { drawing, enabled, wheel, largestFit, besideList },
  );
  return (
    <div ref={keys} data-testid="keys" tabIndex={-1}>
      <span ref={level} data-testid="level" />
      <button type="button" onClick={zoom.zoomIn}>
        In
      </button>
      <button type="button" onClick={zoom.zoomOut}>
        Out
      </button>
      <button type="button" onClick={zoom.fit}>
        Fit
      </button>
      <div ref={canvas} data-testid="canvas">
        <div ref={layer} data-testid="layer">
          <button type="button">Node</button>
        </div>
      </div>
    </div>
  );
}

function levelShown(): string {
  return screen.getByTestId("level").textContent;
}

function transform(): string {
  return screen.getByTestId("layer").style.transform;
}

function resize(width: number, height: number) {
  size.width = width;
  size.height = height;
  act(() => {
    for (const callback of observers.live) callback();
  });
}

beforeEach(() => {
  size.width = 1112;
  size.height = 312;
  vi.stubGlobal("ResizeObserver", WatchingResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => size.width,
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    () => size.height,
  );
  HTMLElement.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
});

it("opens fitted to the canvas, with its level", () => {
  render(<Zoomed />);

  expect(levelShown()).toBe("200%");
  expect(transform()).toBe("translate(56px, 56px) scale(2)");
});

it("zooms on the pointer at each wheel step, and keeps the page from scrolling", () => {
  render(<Zoomed />);

  const wheel = new WheelEvent("wheel", {
    deltaY: -100,
    clientX: 56,
    clientY: 56,
    cancelable: true,
  });
  act(() => {
    screen.getByTestId("canvas").dispatchEvent(wheel);
  });

  expect(wheel.defaultPrevented).toBe(true);
  expect(levelShown()).toBe("249%");
  expect(transform()).toBe(
    `translate(56px, 56px) scale(${2 * Math.exp(0.22)})`,
  );
});

it("lets a plain wheel scroll the page when the wheel zooms only with a modifier", () => {
  render(<Zoomed wheel="zooms-with-a-modifier" />);
  const canvas = screen.getByTestId("canvas");

  const plain = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
  act(() => {
    canvas.dispatchEvent(plain);
  });
  expect(plain.defaultPrevented).toBe(false);
  expect(levelShown()).toBe("200%");

  for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
    const zooming = new WheelEvent("wheel", {
      deltaY: -100,
      cancelable: true,
      ...modifier,
    });
    act(() => {
      canvas.dispatchEvent(zooming);
    });
    expect(zooming.defaultPrevented).toBe(true);
  }
  expect(levelShown()).not.toBe("200%");
});

it("fits no larger than its largest fit", () => {
  render(<Zoomed largestFit={1} />);

  expect(levelShown()).toBe("100%");
  expect(transform()).toBe("translate(306px, 106px) scale(1)");
});

it("zooms by the keys of the mockup, and moves by the arrows", () => {
  render(<Zoomed />);
  const keys = screen.getByTestId("keys");

  fireEvent.keyDown(keys, { key: "+" });
  expect(levelShown()).toBe("250%");
  fireEvent.keyDown(keys, { key: "-" });
  expect(levelShown()).toBe("200%");
  fireEvent.keyDown(keys, { key: "=" });
  expect(levelShown()).toBe("250%");
  fireEvent.keyDown(keys, { key: "0" });
  expect(transform()).toBe("translate(56px, 56px) scale(2)");

  fireEvent.keyDown(keys, { key: "ArrowLeft" });
  expect(transform()).toBe("translate(104px, 56px) scale(2)");
  fireEvent.keyDown(keys, { key: "ArrowUp" });
  fireEvent.keyDown(keys, { key: "ArrowRight" });
  fireEvent.keyDown(keys, { key: "ArrowDown" });
  expect(transform()).toBe("translate(56px, 56px) scale(2)");
});

it("leaves ⌘0, ⌘= and ⌃- to the zoom of the page", () => {
  render(<Zoomed />);
  const keys = screen.getByTestId("keys");
  fireEvent.keyDown(keys, { key: "+" });

  const untouched = [
    fireEvent.keyDown(keys, { key: "0", metaKey: true }),
    fireEvent.keyDown(keys, { key: "=", metaKey: true }),
    fireEvent.keyDown(keys, { key: "-", ctrlKey: true }),
    fireEvent.keyDown(keys, { key: "x" }),
  ];

  expect(untouched).toEqual([true, true, true, true]);
  expect(levelShown()).toBe("250%");
});

it("follows a drag of the main button", () => {
  render(<Zoomed />);
  const canvas = screen.getByTestId("canvas");

  fireEvent.pointerDown(canvas, { button: 0, clientX: 10, clientY: 10 });
  expect(canvas).toHaveAttribute("data-dragging");
  fireEvent.pointerMove(canvas, { clientX: 40, clientY: 30 });
  fireEvent.pointerMove(canvas, { clientX: 50, clientY: 30 });
  fireEvent.pointerUp(canvas);
  fireEvent.pointerMove(canvas, { clientX: 500, clientY: 500 });

  expect(transform()).toBe("translate(96px, 76px) scale(2)");
  expect(canvas).not.toHaveAttribute("data-dragging");
});

it("does not drag from a button inside the drawing", () => {
  render(<Zoomed />);
  const canvas = screen.getByTestId("canvas");

  fireEvent.pointerDown(screen.getByRole("button", { name: "Node" }), {
    button: 0,
    clientX: 10,
    clientY: 10,
  });
  fireEvent.pointerMove(canvas, { clientX: 40, clientY: 30 });

  expect(canvas).not.toHaveAttribute("data-dragging");
  expect(transform()).toBe("translate(56px, 56px) scale(2)");
});

it("does not drag with another button", () => {
  render(<Zoomed />);
  const canvas = screen.getByTestId("canvas");

  fireEvent.pointerDown(canvas, { button: 2, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(canvas, { clientX: 40, clientY: 30 });

  expect(transform()).toBe("translate(56px, 56px) scale(2)");
});

it("fits again on a double click", () => {
  render(<Zoomed />);
  fireEvent.keyDown(screen.getByTestId("keys"), { key: "+" });

  fireEvent.doubleClick(screen.getByTestId("canvas"));

  expect(levelShown()).toBe("200%");
});

it("zooms and fits from its buttons", () => {
  render(<Zoomed />);

  fireEvent.click(screen.getByRole("button", { name: "In" }));
  expect(levelShown()).toBe("250%");
  fireEvent.click(screen.getByRole("button", { name: "Out" }));
  fireEvent.click(screen.getByRole("button", { name: "Out" }));
  expect(levelShown()).toBe("160%");
  fireEvent.click(screen.getByRole("button", { name: "Fit" }));
  expect(levelShown()).toBe("200%");
});

it("fits again when the canvas resizes, until the first gesture", () => {
  render(<Zoomed />);

  resize(612, 312);
  expect(levelShown()).toBe("100%");

  fireEvent.keyDown(screen.getByTestId("keys"), { key: "ArrowLeft" });
  resize(1112, 312);
  expect(levelShown()).toBe("100%");

  fireEvent.keyDown(screen.getByTestId("keys"), { key: "0" });
  resize(1112, 312);
  expect(levelShown()).toBe("200%");
});

it("does nothing and shows no level while disabled", () => {
  render(<Zoomed enabled={false} />);

  fireEvent.keyDown(screen.getByTestId("keys"), { key: "+" });
  fireEvent.click(screen.getByRole("button", { name: "In" }));

  expect(levelShown()).toBe("");
  expect(transform()).toBe("");
});

it("empties its level once disabled", () => {
  const { rerender } = render(<Zoomed />);

  rerender(<Zoomed enabled={false} />);

  expect(levelShown()).toBe("");
  expect(observers.live.size).toBe(0);
});

it("waits for a drawing", () => {
  render(<Zoomed drawing={null} />);

  expect(levelShown()).toBe("");
});

it("stops listening once unmounted", () => {
  const { unmount } = render(<Zoomed />);
  const keys = screen.getByTestId("keys");

  unmount();

  expect(fireEvent.keyDown(keys, { key: "+" })).toBe(true);
  expect(observers.live.size).toBe(0);
});

it("leaves the up and down keys to the list beside it when it is told to", () => {
  render(<Zoomed wheel="pans" besideList />);
  const before = transform();

  const free = fireEvent.keyDown(screen.getByTestId("keys"), {
    key: "ArrowDown",
  });

  expect(free).toBe(true);
  expect(transform()).toBe(before);
});

it("moves the drawing on a plain wheel when the wheel pans", () => {
  render(<Zoomed wheel="pans" />);

  act(() => {
    screen
      .getByTestId("canvas")
      .dispatchEvent(new WheelEvent("wheel", { deltaY: 30, cancelable: true }));
  });

  expect(levelShown()).toBe("200%");
  expect(transform()).toBe("translate(56px, 26px) scale(2)");
});
