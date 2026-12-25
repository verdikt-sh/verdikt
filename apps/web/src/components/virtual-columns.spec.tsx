import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  VirtualColumnList,
  VirtualColumns,
} from "~/components/virtual-columns";

const WIDTH = 600;
const HEIGHT = 400;

type Column = { id: string; ids: readonly string[] };

function scrollTo(this: Element, options?: ScrollToOptions | number): void {
  if (typeof options !== "object") return;
  this.scrollLeft = options.left ?? this.scrollLeft;
  this.scrollTop = options.top ?? this.scrollTop;
}

function columnsOf(count: number, cards: number): Column[] {
  return Array.from({ length: count }, (_, column) => ({
    id: `column-${column}`,
    ids: Array.from({ length: cards }, (__, card) => `card-${column}-${card}`),
  }));
}

function Board({ columns }: { columns: readonly Column[] }) {
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  return (
    <div ref={setScroll} role="region" aria-label="Board">
      {scroll !== null && (
        <VirtualColumns
          columns={columns}
          columnKey={(column) => column.id}
          width={256}
          gap={12}
          scrollParent={scroll}
          aria-label="Columns"
          renderColumn={(column) => (
            <section aria-label={column.id}>
              <VirtualColumnList
                ids={column.ids}
                estimate={() => 60}
                gap={6}
                scrollParent={scroll}
                aria-label={`${column.id} cards`}
                renderRow={(id) => <span>{id}</span>}
              />
            </section>
          )}
        />
      )}
    </div>
  );
}

function mountedColumns(): string[] {
  return screen
    .getAllByRole("region")
    .filter((region) => region.getAttribute("aria-label") !== "Board")
    .map((region) => region.getAttribute("aria-label") ?? "");
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(
    HEIGHT,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(256);
  Element.prototype.scrollTo = scrollTo;
});

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "scrollTo");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("mounts only the columns near the screen", () => {
  render(<Board columns={columnsOf(50, 3)} />);

  const mounted = mountedColumns();
  expect(mounted[0]).toBe("column-0");
  expect(mounted.length).toBeGreaterThanOrEqual(3);
  expect(mounted.length).toBeLessThanOrEqual(4);
  expect(
    screen.queryByRole("region", { name: "column-49" }),
  ).not.toBeInTheDocument();
});

it("mounts only the cards near the screen in a column", () => {
  render(<Board columns={columnsOf(1, 100)} />);

  const cards = within(
    screen.getByRole("list", { name: "column-0 cards" }),
  ).getAllByRole("listitem");
  expect(cards[0]).toHaveTextContent("card-0-0");
  expect(cards.length).toBeGreaterThanOrEqual(7);
  expect(cards.length).toBeLessThanOrEqual(12);
  expect(screen.getByRole("list", { name: "column-0 cards" })).toHaveStyle({
    "--list-height": `${100 * 60 + 99 * 6}px`,
  });
});

it("mounts the columns and cards the scroll reaches, on both axes", () => {
  render(<Board columns={columnsOf(50, 100)} />);
  const board = screen.getByRole("region", { name: "Board" });

  board.scrollLeft = 40 * 268;
  fireEvent.scroll(board);
  board.scrollTop = 50 * 66;
  fireEvent.scroll(board);

  expect(mountedColumns()).toContain("column-40");
  expect(mountedColumns()).not.toContain("column-0");
  const column = screen.getByRole("list", { name: "column-40 cards" });
  expect(within(column).getByText("card-40-50")).toBeInTheDocument();
  expect(within(column).queryByText("card-40-0")).not.toBeInTheDocument();
});

it("keeps the scroll down when a column mounts as the board scrolls sideways", () => {
  render(<Board columns={columnsOf(50, 100)} />);
  const board = screen.getByRole("region", { name: "Board" });

  board.scrollTop = 50 * 66;
  fireEvent.scroll(board);
  board.scrollLeft = 40 * 268;
  fireEvent.scroll(board);

  expect(mountedColumns()).toContain("column-40");
  expect(board.scrollTop).toBe(50 * 66);
});

it("keeps the scroll down when the cards of a column that mounts are taller than estimated", () => {
  render(<Board columns={columnsOf(50, 100)} />);
  const board = screen.getByRole("region", { name: "Board" });
  board.scrollTop = 50 * 66;
  fireEvent.scroll(board);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(89);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return new DOMRect(0, this === board ? 0 : -board.scrollTop, 256, 89);
    },
  );

  board.scrollLeft = 40 * 268;
  fireEvent.scroll(board);

  expect(mountedColumns()).toContain("column-40");
  expect(board.scrollTop).toBe(50 * 66);
});

it("leaves room before the first mounted column for the ones it skipped", () => {
  render(<Board columns={columnsOf(50, 1)} />);
  const board = screen.getByRole("region", { name: "Board" });

  board.scrollLeft = 10 * 268;
  fireEvent.scroll(board);

  const first = mountedColumns()[0] ?? "";
  const index = Number(first.replace("column-", ""));
  expect(screen.getByRole("group", { name: "Columns" })).toHaveStyle({
    "--columns-before": `${index * 268}px`,
    "--columns-width": `${50 * 256 + 49 * 12}px`,
  });
});
