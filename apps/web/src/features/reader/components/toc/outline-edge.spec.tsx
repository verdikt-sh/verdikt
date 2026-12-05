import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { OutlineEdge } from "~/features/reader/components/toc/outline-edge";
import type { TocEntry } from "~/features/reader/components/toc/outline-list";

function entries(count: number): TocEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    anchor: `section-${index}`,
    level: index % 3 === 2 ? 3 : 2,
    text: `Section ${index}`,
    file: false,
  }));
}

function openEdge(
  options: { marks?: boolean; count?: number; active?: string | null } = {},
) {
  const onPick = vi.fn();
  render(
    <OutlineEdge
      marks={options.marks ?? true}
      title="Plan"
      entries={entries(options.count ?? 4)}
      active={options.active ?? null}
      onPick={onPick}
    />,
  );
  return { onPick, trigger: screen.getByLabelText("Table of contents") };
}

function marksIn(
  trigger: HTMLElement,
  attribute = "data-level",
): HTMLElement[] {
  return within(trigger).queryAllByText(
    (_, element) => element?.hasAttribute(attribute) === true,
  );
}

function outline(): HTMLElement | null {
  return screen.queryByRole("navigation", { name: "Table of contents" });
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function hover(element: Element): void {
  fireEvent.pointerEnter(element, { pointerType: "mouse" });
}

function leave(element: Element): void {
  fireEvent.pointerLeave(element, { pointerType: "mouse" });
}

function tap(element: Element): void {
  fireEvent.pointerDown(element, { pointerType: "touch" });
  fireEvent.click(element);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("shows one mark per heading at rest, however long the document, and no list", () => {
  const { trigger } = openEdge({ count: 48, active: "section-3" });
  expect(marksIn(trigger)).toHaveLength(48);
  expect(marksIn(trigger, "data-current")).toHaveLength(1);
  expect(outline()).toBeNull();
});

it("shows no mark in a narrow reader, only the edge", () => {
  const { trigger } = openEdge({ marks: false });
  expect(marksIn(trigger)).toHaveLength(0);
  expect(outline()).toBeNull();
});

it("opens 150 ms after the pointer reaches the marks, not when it merely passes by", () => {
  const { trigger } = openEdge();
  hover(trigger);
  wait(100);
  leave(trigger);
  wait(400);
  expect(outline()).toBeNull();
  hover(trigger);
  wait(149);
  expect(outline()).toBeNull();
  wait(1);
  expect(outline()).not.toBeNull();
});

it("opens from the edge strip of a narrow reader too", () => {
  const { trigger } = openEdge({ marks: false });
  hover(trigger);
  wait(150);
  expect(outline()).not.toBeNull();
});

it("stays open while the pointer moves from the marks onto the list, and closes 250 ms after it leaves both", () => {
  const { trigger } = openEdge();
  hover(trigger);
  wait(150);
  const list = outline();
  if (list === null) throw new Error("the list did not open");
  leave(trigger);
  wait(100);
  hover(list);
  wait(1000);
  expect(outline()).not.toBeNull();
  leave(list);
  wait(249);
  expect(outline()).not.toBeNull();
  wait(1);
  expect(outline()).toBeNull();
});

it("keeps the list open after a heading is picked", () => {
  const { trigger, onPick } = openEdge();
  hover(trigger);
  wait(150);
  const list = outline();
  if (list === null) throw new Error("the list did not open");
  hover(list);
  fireEvent.click(within(list).getByRole("button", { name: "Section 2" }));
  wait(1000);
  expect(onPick).toHaveBeenCalledWith("section-2");
  expect(outline()).not.toBeNull();
});

it("opens and closes on a tap, on a touch screen", () => {
  const { trigger } = openEdge({ marks: false });
  fireEvent.pointerEnter(trigger, { pointerType: "touch" });
  wait(1000);
  expect(outline()).toBeNull();
  tap(trigger);
  expect(outline()).not.toBeNull();
  fireEvent.pointerLeave(trigger, { pointerType: "touch" });
  wait(1000);
  expect(outline()).not.toBeNull();
  tap(trigger);
  expect(outline()).toBeNull();
});

it("opens from the keyboard and closes on Escape", () => {
  const { trigger } = openEdge();
  fireEvent.click(trigger, { detail: 0 });
  const list = outline();
  if (list === null) throw new Error("the list did not open");
  fireEvent.keyDown(list, { key: "Escape" });
  expect(outline()).toBeNull();
  expect(trigger).toHaveFocus();
});

it("closes a list opened from the keyboard once the focus leaves it, not one opened by the pointer", () => {
  const { trigger } = openEdge();
  fireEvent.click(trigger, { detail: 0 });
  fireEvent.blur(trigger, { relatedTarget: document.body });
  expect(outline()).toBeNull();
  hover(trigger);
  wait(150);
  fireEvent.blur(trigger, { relatedTarget: document.body });
  expect(outline()).not.toBeNull();
});
