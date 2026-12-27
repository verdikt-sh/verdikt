import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as PanelsStore from "~/features/shell/stores/panels";

type Store = typeof PanelsStore;

let store: Store;

async function loadStore(): Promise<void> {
  vi.resetModules();
  store = await import("~/features/shell/stores/panels");
}

function panels() {
  return renderHook(() => ({
    sidebar: store.usePanel("sidebar"),
    right: store.usePanel("right"),
    reading: store.useReadingWidth(),
    script: store.useScriptWidth(),
    kept: store.useKeptPanel(),
    actions: store.usePanelsActions(),
  }));
}

beforeEach(async () => {
  localStorage.clear();
  await loadStore();
});

it("opens both panels at their default widths", () => {
  const { result } = panels();

  expect(result.current).toMatchObject({
    sidebar: { width: 260, folded: false },
    right: { width: 300, folded: false },
  });
});

it("keeps a panel's width while it is folded and gives it back when it unfolds", () => {
  const { result } = panels();
  act(() => {
    result.current.actions.resized("sidebar", 340);
  });

  act(() => {
    result.current.actions.fold("sidebar");
  });
  expect(result.current.sidebar.folded).toBe(true);
  expect(result.current.sidebar.width).toBe(340);

  act(() => {
    result.current.actions.unfold("sidebar");
  });
  expect(result.current.sidebar.folded).toBe(false);
  expect(result.current.sidebar.width).toBe(340);
});

it("resets a panel to its default width, unfolded", () => {
  const { result } = panels();
  act(() => {
    result.current.actions.resized("sidebar", 400);
    result.current.actions.resized("right", 500);
    result.current.actions.fold("right");
  });

  act(() => {
    result.current.actions.reset("sidebar");
    result.current.actions.reset("right");
  });

  expect(result.current).toMatchObject({
    sidebar: { width: 260, folded: false },
    right: { width: 300, folded: false },
  });
});

it("keeps the right panel when space runs out, until the user asks for the sidebar", () => {
  const { result } = panels();
  expect(result.current.kept).toBe("right");

  act(() => {
    result.current.actions.unfold("sidebar");
  });
  expect(result.current.kept).toBe("sidebar");

  act(() => {
    result.current.actions.fold("right");
    result.current.actions.fold("sidebar");
  });
  expect(result.current.kept).toBe("sidebar");

  act(() => {
    result.current.actions.resized("right", 380);
  });
  expect(result.current.kept).toBe("right");

  act(() => {
    result.current.actions.reset("sidebar");
  });
  expect(result.current.kept).toBe("sidebar");
});

it("gives a fresh layout on every request, so the shell applies it again", () => {
  const { result } = panels();
  const before = result.current.sidebar;

  act(() => {
    result.current.actions.reset("sidebar");
  });

  expect(result.current.sidebar).toEqual(before);
  expect(result.current.sidebar).not.toBe(before);
});

it("unfolds a folded panel that is dragged to a width, and rounds it", () => {
  const { result } = panels();
  act(() => {
    result.current.actions.fold("sidebar");
  });

  act(() => {
    result.current.actions.resized("sidebar", 312.6);
  });

  expect(result.current.sidebar.folded).toBe(false);
  expect(result.current.sidebar.width).toBe(313);
});

it("finds the layout it left on the next page", async () => {
  const { result } = panels();
  act(() => {
    result.current.actions.resized("sidebar", 340);
    result.current.actions.fold("right");
  });

  await loadStore();
  const { result: next } = panels();

  expect(next.current).toMatchObject({
    sidebar: { width: 340, folded: false },
    right: { width: 300, folded: true },
  });
});

it("bounds a saved width when it reads it", async () => {
  localStorage.setItem(
    "verdikt:panels",
    JSON.stringify({
      sidebar: { width: 100, folded: false },
      right: { width: 2000, folded: false },
    }),
  );

  await loadStore();
  const { result } = panels();

  expect(result.current.sidebar.width).toBe(200);
  expect(result.current.right.width).toBe(520);
});

it("opens at the defaults when the saved layout cannot be read", async () => {
  localStorage.setItem("verdikt:panels", "{ not json");

  await loadStore();
  const { result } = panels();

  expect(result.current).toMatchObject({
    sidebar: { width: 260, folded: false },
    right: { width: 300, folded: false },
  });
});

it("keeps the reading width apart from the list's, and finds it on the next page", async () => {
  const { result } = panels();
  expect(result.current.reading).toBe(620);

  act(() => {
    result.current.actions.fold("right");
    result.current.actions.unfold("sidebar");
  });
  act(() => {
    result.current.actions.readingResized(812.4);
  });

  expect(result.current.reading).toBe(812);
  expect(result.current.right).toEqual({ width: 300, folded: false });
  expect(result.current.kept).toBe("right");
  await loadStore();
  const { result: next } = panels();
  expect(next.current.reading).toBe(812);
});

it("keeps any reading width above its minimum and resets it to 620", () => {
  const { result } = panels();

  act(() => {
    result.current.actions.readingResized(2000);
  });
  expect(result.current.reading).toBe(2000);

  act(() => {
    result.current.actions.readingResized(100);
  });
  expect(result.current.reading).toBe(380);

  act(() => {
    result.current.actions.readingReset();
  });
  expect(result.current.reading).toBe(620);
});

it("keeps the width of a tool's script apart from the reading width, and resets it to 440", () => {
  const { result } = panels();
  expect(result.current.script).toBe(440);

  act(() => {
    result.current.actions.scriptResized(560.4);
  });
  expect(result.current.script).toBe(560);
  expect(result.current.reading).toBe(620);

  act(() => {
    result.current.actions.scriptReset();
  });
  expect(result.current.script).toBe(440);
});
