import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MeasuredVirtualList,
  type MeasuredVirtualListHandle,
  VirtualList,
  type VirtualWindow,
} from "~/components/virtual-list";

type Row = { key: string; height: number };

const VIEWPORT = 400;

let listRows: Row[] = [];

const resizeObservers: FakeResizeObserver[] = [];

function rowsOf(count: number, height = 100): Row[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `row-${index}`,
    height,
  }));
}

function heightOf(element: HTMLElement, all: readonly Row[]): number {
  const index = element.dataset.index;
  if (index === undefined) return VIEWPORT;
  return all[Number(index)]?.height ?? 0;
}

function List({
  rows,
  handle,
  onWindowChange,
  estimate = 10,
}: {
  rows: readonly Row[];
  handle?: React.Ref<MeasuredVirtualListHandle>;
  onWindowChange?: (window: VirtualWindow) => void;
  estimate?: number;
}) {
  return (
    <MeasuredVirtualList
      aria-label="Rows"
      role="list"
      rows={rows}
      rowKey={(row) => row.key}
      estimateHeight={() => estimate}
      renderRow={(row, index) => (
        <div role="listitem">
          {row.key} at {index}
        </div>
      )}
      overscan={1}
      paddingStart={20}
      paddingEnd={30}
      {...(handle === undefined ? {} : { handle })}
      {...(onWindowChange === undefined ? {} : { onWindowChange })}
    />
  );
}

function FilledIn({
  onFill,
  children,
}: {
  onFill: () => void;
  children: React.ReactNode;
}) {
  useLayoutEffect(onFill, [onFill]);
  return <div>{children}</div>;
}

function rowHeightOf(row: Row): number {
  return row.height;
}

function rowKeyOf(row: Row): string {
  return row.key;
}

class FakeResizeObserver {
  public readonly targets = new Set<Element>();
  public readonly notify: ResizeObserverCallback;

  public constructor(notify: ResizeObserverCallback) {
    this.notify = notify;
    resizeObservers.push(this);
  }

  public observe(target: Element): void {
    this.targets.add(target);
  }

  public unobserve(target: Element): void {
    this.targets.delete(target);
  }

  public disconnect(): void {
    this.targets.clear();
  }
}

function rowHolders(): (HTMLElement | null)[] {
  return screen.getAllByRole("listitem").map((item) => item.parentElement);
}

function rowTops(): (string | null | undefined)[] {
  return rowHolders().map((holder) => holder?.getAttribute("style"));
}

function isRow(index: string): (target: Element) => boolean {
  return (target) =>
    target instanceof HTMLElement && target.dataset.index === index;
}

function scrollList(top: number) {
  const list = screen.getByRole("list", { name: "Rows" });
  list.scrollTop = top;
  fireEvent.scroll(list);
}

beforeEach(() => {
  listRows = rowsOf(100);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(
    VIEWPORT,
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(
    100_000,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return heightOf(this, listRows);
    },
  );
  HTMLElement.prototype.scrollTo = function (
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    const top = typeof options === "object" ? (options.top ?? 0) : 0;
    if (top === this.scrollTop) return;
    this.scrollTop = top;
    fireEvent.scroll(this);
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resizeObservers.length = 0;
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

describe("MeasuredVirtualList", () => {
  it("mounts only the rows near the screen", () => {
    render(<List rows={listRows} estimate={100} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByText("row-0 at 0")).toBeInTheDocument();
    expect(screen.queryByText("row-5 at 5")).not.toBeInTheDocument();
  });

  it("places the rows by their measured heights, after the padding", async () => {
    listRows = [
      { key: "a", height: 30 },
      { key: "b", height: 120 },
      { key: "c", height: 50 },
    ];
    render(<List rows={listRows} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const tops = screen
      .getAllByRole("listitem")
      .map((item) => item.parentElement?.getAttribute("style"));
    expect(tops).toEqual([
      "--row-top: 20px;",
      "--row-top: 50px;",
      "--row-top: 170px;",
    ]);
    const list = screen.getByRole("list", { name: "Rows" });
    expect(list.firstElementChild?.getAttribute("style")).toContain(
      "--list-height: 250px",
    );
  });

  it("follows the scroll and reports a window the user scrolled", () => {
    const windows: VirtualWindow[] = [];
    render(
      <List
        rows={listRows}
        estimate={100}
        onWindowChange={(window) => windows.push(window)}
      />,
    );
    fireEvent.wheel(screen.getByRole("list", { name: "Rows" }));
    act(() => {
      scrollList(5000);
    });
    expect(screen.getByText("row-50 at 50")).toBeInTheDocument();
    expect(screen.queryByText("row-0 at 0")).not.toBeInTheDocument();
    expect(windows.at(-1)).toMatchObject({ scrollOffset: 5000, byUser: true });
    expect(windows.at(-1)?.items[0]).toEqual({
      index: 48,
      start: 4820,
      size: 100,
    });
    expect(windows[0]?.startOfKey("row-48")).toBe(4820);
  });

  it("says the user scrolled until the scroll settles, and not after", async () => {
    const windows: VirtualWindow[] = [];
    render(
      <List
        rows={listRows}
        estimate={100}
        onWindowChange={(window) => windows.push(window)}
      />,
    );
    fireEvent.wheel(screen.getByRole("list", { name: "Rows" }));
    act(() => {
      scrollList(5000);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(windows.at(-1)).toMatchObject({ scrollOffset: 5000, byUser: true });
    const settled = windows.length;
    act(() => {
      scrollList(8000);
    });
    expect(windows.length).toBeGreaterThan(settled);
    expect(windows.slice(settled).every((window) => !window.byUser)).toBe(true);
  });

  it("never says the user scrolled for a measurement or a scroll without input", async () => {
    const windows: VirtualWindow[] = [];
    render(
      <List
        rows={listRows}
        onWindowChange={(window) => windows.push(window)}
      />,
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    act(() => {
      scrollList(3000);
    });
    expect(windows.length).toBeGreaterThan(1);
    expect(windows.every((window) => !window.byUser)).toBe(true);
  });

  it("scrolls to a row on demand, and says the user did not", () => {
    const handle = createRef<MeasuredVirtualListHandle>();
    const windows: VirtualWindow[] = [];
    render(
      <List
        rows={listRows}
        estimate={100}
        handle={handle}
        onWindowChange={(window) => windows.push(window)}
      />,
    );
    act(() => {
      handle.current?.scrollToKey("row-30", { align: "start" });
    });
    const list = screen.getByRole("list", { name: "Rows" });
    expect(list.scrollTop).toBe(3020);
    expect(windows.at(-1)).toMatchObject({ byUser: false });
    expect(handle.current?.startOfKey("row-30")).toBe(3020);
    expect(handle.current?.startOfKey("row-500")).toBe(20);
  });

  it("centres a row, and gives the user back the scroll when they move", () => {
    const handle = createRef<MeasuredVirtualListHandle>();
    const windows: VirtualWindow[] = [];
    render(
      <List
        rows={listRows}
        estimate={100}
        handle={handle}
        onWindowChange={(window) => windows.push(window)}
      />,
    );
    act(() => {
      handle.current?.scrollToKey("row-30", { align: "center" });
    });
    expect(screen.getByRole("list", { name: "Rows" }).scrollTop).toBe(2870);
    const list = screen.getByRole("list", { name: "Rows" });
    fireEvent.wheel(list);
    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.touchStart(list);
    fireEvent.pointerDown(list);
    act(() => {
      scrollList(100);
    });
    expect(windows.at(-1)).toMatchObject({ scrollOffset: 100, byUser: true });
  });

  it("keeps its own scroll element: a caller reaches it through the handle, not a ref", () => {
    const handle = createRef<MeasuredVirtualListHandle>();
    render(
      <MeasuredVirtualList
        // @ts-expect-error -- the list owns the ref of the element it scrolls
        ref={createRef<HTMLDivElement>()}
        aria-label="Rows"
        role="list"
        rows={listRows}
        rowKey={(row) => row.key}
        estimateHeight={() => 100}
        renderRow={(row) => <div role="listitem">{row.key}</div>}
        handle={handle}
      />,
    );
    expect(handle.current?.scrollElement()).toBe(
      screen.getByRole("list", { name: "Rows" }),
    );
  });

  it("scrolls back to the top, and ignores a key it does not hold", () => {
    const handle = createRef<MeasuredVirtualListHandle>();
    render(<List rows={listRows} estimate={100} handle={handle} />);
    act(() => {
      handle.current?.scrollToKey("row-40", { align: "start" });
    });
    act(() => {
      handle.current?.scrollToKey("row-500", { align: "start" });
    });
    const list = screen.getByRole("list", { name: "Rows" });
    expect(list.scrollTop).toBe(4020);
    act(() => {
      handle.current?.scrollToTop();
    });
    expect(list.scrollTop).toBe(0);
  });

  it("finds the place of many rows without searching the list for each one, scroll after scroll", () => {
    let reads = 0;
    const counted = (row: Row) => {
      reads += 1;
      return row.key;
    };
    const asked = listRows.filter((_, index) => index % 2 === 0);
    const starts: number[][] = [];
    const readsAtEach: number[] = [];
    render(
      <MeasuredVirtualList
        aria-label="Rows"
        role="list"
        rows={listRows}
        rowKey={counted}
        estimateHeight={() => 100}
        renderRow={(row) => <div role="listitem">{row.key}</div>}
        onWindowChange={({ startOfKey }) => {
          const before = reads;
          starts.push(asked.map(({ key }) => startOfKey(key)));
          readsAtEach.push(reads - before);
        }}
      />,
    );
    act(() => {
      scrollList(3000);
    });
    act(() => {
      scrollList(5000);
    });

    expect(starts.length).toBeGreaterThan(1);
    expect(starts.at(-1)).toEqual(asked.map((_, index) => index * 200));
    expect(readsAtEach.reduce((sum, count) => sum + count, 0)).toBe(
      listRows.length,
    );
  });

  it("finds the new place of a row when the rows change", () => {
    const handle = createRef<MeasuredVirtualListHandle>();
    const [a, b, c] = rowsOf(3);
    if (a === undefined || b === undefined || c === undefined) return;
    const { rerender } = render(
      <List rows={[a, b, c]} estimate={100} handle={handle} />,
    );
    expect(handle.current?.startOfKey("row-1")).toBe(120);

    rerender(<List rows={[b, a, c]} estimate={100} handle={handle} />);
    expect(handle.current?.startOfKey("row-1")).toBe(20);
    expect(handle.current?.startOfKey("row-0")).toBe(120);
    expect(handle.current?.startOfKey("row-2")).toBe(220);
  });

  it("does not lay out every row again when the user scrolls", () => {
    listRows = rowsOf(3000);
    const keyOf = vi.fn((row: Row) => row.key);
    render(
      <MeasuredVirtualList
        aria-label="Rows"
        role="list"
        rows={listRows}
        rowKey={keyOf}
        estimateHeight={rowHeightOf}
        renderRow={rowKeyOf}
      />,
    );
    keyOf.mockClear();
    fireEvent.wheel(screen.getByRole("list", { name: "Rows" }));
    act(() => {
      scrollList(50_000);
    });
    expect(screen.getByText("row-500")).toBeInTheDocument();
    expect(keyOf.mock.calls.length).toBeLessThan(100);
  });

  it("measures the rows once their content has filled itself in, not between two rows", () => {
    const steps: string[] = [];
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        steps.push("measured");
        return heightOf(this, listRows);
      },
    );
    render(
      <MeasuredVirtualList
        aria-label="Rows"
        role="list"
        rows={listRows}
        rowKey={rowKeyOf}
        estimateHeight={rowHeightOf}
        renderRow={(row) => (
          <FilledIn
            onFill={() => {
              steps.push("filled");
            }}
          >
            {row.key}
          </FilledIn>
        )}
        overscan={1}
      />,
    );
    const filled = steps.filter((step) => step === "filled").length;
    expect(filled).toBe(5);
    expect(steps.slice(0, filled)).toEqual(Array(filled).fill("filled"));
    expect(steps.slice(filled)).toContain("measured");
  });

  it("moves the rows below a row that grows in the frame it grows, before the next paint", async () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    listRows = [
      { key: "a", height: 30 },
      { key: "b", height: 100 },
      { key: "c", height: 50 },
    ];
    render(<List rows={listRows} estimate={100} />);
    expect(rowTops()).toEqual([
      "--row-top: 20px;",
      "--row-top: 50px;",
      "--row-top: 150px;",
    ]);
    const observer = resizeObservers.find((candidate) =>
      [...candidate.targets].some(isRow("1")),
    );
    const grown = [...(observer?.targets ?? [])].find(isRow("1"));
    if (observer === undefined || grown === undefined) {
      throw new Error("the grown row is not observed");
    }

    await act(async () => {
      observer.notify(
        [
          {
            target: grown,
            borderBoxSize: [{ blockSize: 180, inlineSize: 600 }],
          } as unknown as ResizeObserverEntry,
        ],
        observer,
      );
      await Promise.resolve();
      expect(rowTops()).toEqual([
        "--row-top: 20px;",
        "--row-top: 50px;",
        "--row-top: 230px;",
      ]);
    });
  });

  it("puts each row back at its place after a render, whatever was written to it between two renders", () => {
    listRows = [
      { key: "a", height: 30 },
      { key: "b", height: 100 },
      { key: "c", height: 50 },
    ];
    const { rerender } = render(<List rows={listRows} estimate={100} />);
    const moved = rowHolders()[2];
    if (moved === null || moved === undefined) {
      throw new Error("the row has no holder");
    }
    moved.style.setProperty("--row-top", "230px");

    rerender(<List rows={listRows} estimate={100} />);

    expect(rowTops()).toEqual([
      "--row-top: 20px;",
      "--row-top: 50px;",
      "--row-top: 150px;",
    ]);
  });

  it("still calls the input handlers it is given", () => {
    const seen: string[] = [];
    render(
      <MeasuredVirtualList
        aria-label="Rows"
        role="list"
        rows={listRows}
        rowKey={(row) => row.key}
        estimateHeight={() => 100}
        renderRow={(row) => row.key}
        onWheel={() => seen.push("wheel")}
        onTouchStart={() => seen.push("touch")}
        onKeyDown={() => seen.push("key")}
        onPointerDown={() => seen.push("pointer")}
      />,
    );
    const list = screen.getByRole("list", { name: "Rows" });
    fireEvent.wheel(list);
    fireEvent.touchStart(list);
    fireEvent.keyDown(list, { key: "End" });
    fireEvent.pointerDown(list);
    expect(seen).toEqual(["wheel", "touch", "key", "pointer"]);
  });
});

function endOf(list: HTMLElement): number {
  return list.scrollHeight - VIEWPORT;
}

function Measured({ rows }: { rows: readonly Row[] }) {
  return (
    <VirtualList
      aria-label="Measured rows"
      role="list"
      measured
      rows={rows}
      rowKey={rowKeyOf}
      rowHeight={() => 50}
      keepMounted={[]}
      keepVisible={null}
      overscan={1}
      renderRow={(row) => <div role="listitem">{row.key}</div>}
    />
  );
}

function openMeasured(): {
  list: HTMLElement;
  show: (rows: readonly Row[]) => void;
} {
  listRows = rowsOf(100);
  const { rerender } = render(<Measured rows={listRows} />);
  return {
    list: screen.getByRole("list", { name: "Measured rows" }),
    show: (rows) => {
      listRows = [...rows];
      rerender(<Measured rows={rows} />);
    },
  };
}

function scrollListTo(list: HTMLElement, top: number): void {
  list.scrollTop = top;
  fireEvent.scroll(list);
}

describe("VirtualList with known heights", () => {
  const rows = rowsOf(3000);

  function listOf(rowHeight: (row: Row) => number, rowKey = rowKeyOf) {
    return (
      <VirtualList
        aria-label="Known rows"
        role="list"
        rows={rows}
        rowKey={rowKey}
        rowHeight={rowHeight}
        keepMounted={[]}
        keepVisible={null}
        renderRow={rowKeyOf}
      />
    );
  }

  it("does not lay out every row again when the user scrolls", () => {
    const keyOf = vi.fn((row: Row) => row.key);
    render(listOf(rowHeightOf, keyOf));
    keyOf.mockClear();
    act(() => {
      scrollListTo(screen.getByRole("list", { name: "Known rows" }), 50_000);
    });
    expect(screen.getByText("row-500")).toBeInTheDocument();
    expect(keyOf.mock.calls.length).toBeLessThan(100);
  });

  it("lays the rows out again when their height changes", () => {
    const { container, rerender } = render(listOf(() => 100));
    expect(container.innerHTML).toContain("--list-height: 300000px");
    rerender(listOf(() => 40));
    expect(container.innerHTML).toContain("--list-height: 120000px");
  });
});

describe("VirtualList with measured rows", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      function scrollHeight(this: HTMLElement) {
        const height = /--list-height: ([\d.]+)px/u.exec(this.innerHTML)?.[1];
        return Number(height ?? 0);
      },
    );
  });

  it("stays at the end while the last rows turn out taller than expected", () => {
    const { list } = openMeasured();

    scrollListTo(list, endOf(list));

    expect(screen.getByText("row-99")).toBeInTheDocument();
    expect(list.scrollTop).toBe(endOf(list));
  });

  it("reaches the end when the End key sends a slow scroll there and the list grows on the way", () => {
    const { list } = openMeasured();

    fireEvent.keyDown(document.body, { key: "End" });
    scrollListTo(list, 600);

    expect(screen.getByText("row-99")).toBeInTheDocument();
    expect(list.scrollTop).toBe(endOf(list));
  });

  it("reaches the top when the Home key sends a slow scroll there", () => {
    const { list } = openMeasured();
    scrollListTo(list, endOf(list));

    fireEvent.keyDown(document.body, { key: "Home" });
    scrollListTo(list, 2000);

    expect(list.scrollTop).toBe(0);
    expect(screen.getByText("row-0")).toBeInTheDocument();
  });

  it("lets the user scroll back up from the end", () => {
    const { list } = openMeasured();
    fireEvent.keyDown(document.body, { key: "End" });
    scrollListTo(list, 600);
    const { scrollTop } = list;

    fireEvent.wheel(list);
    scrollListTo(list, scrollTop - 900);

    expect(list.scrollTop).toBeLessThan(endOf(list) - VIEWPORT);
    expect(screen.queryByText("row-99")).not.toBeInTheDocument();
  });

  it("leaves a scroll that stops elsewhere, and does not follow rows added after the end", () => {
    const { list, show } = openMeasured();
    scrollListTo(list, 1000);
    expect(list.scrollTop).toBeLessThan(endOf(list) - VIEWPORT);

    scrollListTo(list, endOf(list));
    const { scrollTop } = list;
    show(rowsOf(120));

    expect(list.scrollTop).toBe(scrollTop);
  });
});
