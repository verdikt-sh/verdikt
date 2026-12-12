import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { MeasuredVirtualListHandle } from "~/components/virtual-list";
import { useThreadReveal } from "~/features/reader/hooks/use-thread-reveal";

type Reveal = { selected: string | null; target: string | null };

const VIEW = { top: 0, bottom: 800 };

function rectOf({ top, bottom }: { top: number; bottom: number }): DOMRect {
  return DOMRect.fromRect({ x: 0, y: top, width: 600, height: bottom - top });
}

function fakeList(scroller: HTMLElement) {
  const scrollToKey = vi.fn<MeasuredVirtualListHandle["scrollToKey"]>();
  const list = {
    current: {
      scrollToKey,
      scrollToTop: () => undefined,
      position: () => ({ offset: 0, measured: [] }),
      startOfKey: () => 0,
      firstIndex: () => 0,
      scrollElement: () => scroller,
    },
  };
  return { list, scrollToKey };
}

function viewWith(rows: Record<string, { top: number; bottom: number }>) {
  const root = document.createElement("div");
  root.getBoundingClientRect = () => rectOf(VIEW);
  for (const [key, bounds] of Object.entries(rows)) {
    const row = document.createElement("div");
    row.dataset.rowKey = key;
    row.getBoundingClientRect = () => rectOf(bounds);
    root.append(row);
  }
  document.body.append(root);
  return root;
}

function revealIn(root: HTMLElement, initial: Reveal) {
  const { list, scrollToKey } = fakeList(root);
  const { rerender } = renderHook(
    (props: Reveal) => {
      useThreadReveal({ list, root, ...props });
    },
    { initialProps: initial },
  );
  return { rerender, scrollToKey };
}

afterEach(() => {
  document.body.replaceChildren();
});

it("does not scroll to the thread selected when the view mounts", () => {
  const root = viewWith({});
  const { scrollToKey } = revealIn(root, {
    selected: "thread-1",
    target: "block-40",
  });
  expect(scrollToKey).not.toHaveBeenCalled();
});

it("centres the block of a newly selected thread whose row is not mounted", () => {
  const root = viewWith({});
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: "block-40" });
  expect(scrollToKey).toHaveBeenCalledExactlyOnceWith("block-40", {
    align: "center",
  });
});

it("leaves the view still when the selected block is mounted inside the zone", () => {
  const root = viewWith({ "block-4": { top: 300, bottom: 360 } });
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: "block-4" });
  expect(scrollToKey).not.toHaveBeenCalled();
});

it.each([
  ["under 40 px from the top", { top: -80, bottom: 30 }],
  ["under 160 px from the bottom", { top: 660, bottom: 720 }],
])("centres a mounted block %s", (_where, bounds) => {
  const root = viewWith({ "block-4": bounds });
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: "block-4" });
  expect(scrollToKey).toHaveBeenCalledExactlyOnceWith("block-4", {
    align: "center",
  });
});

it("brings the Outdated section to the top for an outdated thread", () => {
  const root = viewWith({});
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: "outdated" });
  expect(scrollToKey).toHaveBeenCalledExactlyOnceWith("outdated", {
    align: "start",
  });
});

it("waits for a reopened thread to be placed, then scrolls once", () => {
  const root = viewWith({});
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: null });
  expect(scrollToKey).not.toHaveBeenCalled();
  rerender({ selected: "thread-1", target: "block-12" });
  rerender({ selected: "thread-1", target: "block-13" });
  expect(scrollToKey).toHaveBeenCalledExactlyOnceWith("block-12", {
    align: "center",
  });
});

it("does not scroll again when the same thread is chosen again", () => {
  const root = viewWith({});
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: "block-12" });
  rerender({ selected: "thread-1", target: "block-12" });
  expect(scrollToKey).toHaveBeenCalledOnce();
});

it("scrolls again after the thread was closed and chosen anew", () => {
  const root = viewWith({});
  const { rerender, scrollToKey } = revealIn(root, {
    selected: "thread-1",
    target: "block-12",
  });
  rerender({ selected: null, target: null });
  rerender({ selected: "thread-1", target: "block-12" });
  expect(scrollToKey).toHaveBeenCalledExactlyOnceWith("block-12", {
    align: "center",
  });
});

it("brings the card of the thread into view once it is painted", async () => {
  const root = viewWith({});
  root.scrollTop = 500;
  const { rerender } = revealIn(root, { selected: null, target: null });
  rerender({ selected: "thread-1", target: "block-40" });
  const card = document.createElement("article");
  card.dataset.thread = "thread-1";
  card.getBoundingClientRect = () => rectOf({ top: 700, bottom: 900 });
  root.append(card);
  await vi.waitFor(() => {
    expect(root.scrollTop).toBe(600);
  });
});

function paintCard(root: HTMLElement): void {
  const card = document.createElement("article");
  card.dataset.thread = "thread-1";
  card.getBoundingClientRect = () => rectOf({ top: 700, bottom: 900 });
  root.append(card);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

it("brings an already painted card into view when its block is out of the zone", async () => {
  const root = viewWith({ "block-40": { top: 900, bottom: 960 } });
  paintCard(root);
  root.scrollTop = 500;
  const { rerender, scrollToKey } = revealIn(root, {
    selected: null,
    target: null,
  });
  rerender({ selected: "thread-1", target: "block-40" });
  expect(scrollToKey).toHaveBeenCalledOnce();
  await vi.waitFor(() => {
    expect(root.scrollTop).toBe(600);
  });
});

it("still brings the card into view when the thread's block moves before it is painted", async () => {
  const root = viewWith({});
  root.scrollTop = 500;
  const { rerender } = revealIn(root, { selected: null, target: null });
  rerender({ selected: "thread-1", target: "block-40" });
  await nextFrame();
  rerender({ selected: "thread-1", target: "block-41" });
  paintCard(root);
  await vi.waitFor(() => {
    expect(root.scrollTop).toBe(600);
  });
});

it("gives up on the card once the user scrolls", async () => {
  const root = viewWith({});
  root.scrollTop = 500;
  const { rerender } = revealIn(root, { selected: null, target: null });
  rerender({ selected: "thread-1", target: "block-40" });
  root.dispatchEvent(new WheelEvent("wheel"));
  await nextFrame();
  paintCard(root);
  await nextFrame();
  await nextFrame();
  expect(root.scrollTop).toBe(500);
});
