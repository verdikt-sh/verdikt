import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as SidebarStore from "~/features/sidebar/stores/sidebar";

let store: typeof SidebarStore;

beforeEach(async () => {
  vi.resetModules();
  store = await import("~/features/sidebar/stores/sidebar");
});

function sidebar() {
  return renderHook(() => ({
    expanded: store.useExpandedRows(),
    folded: store.useFoldedRows(),
    selected: store.useSelectedRow(),
    renaming: store.useRenamingRow(),
    actions: store.useSidebarActions(),
  }));
}

it("opens with nothing expanded, selected or renamed", () => {
  const { result } = sidebar();

  expect(result.current.expanded.size).toBe(0);
  expect(result.current.selected).toBeNull();
  expect(result.current.renaming).toBeNull();
});

it("renames one row at a time, until its rename stops", () => {
  const { result } = sidebar();

  act(() => {
    result.current.actions.startRenaming("session:a:1");
  });
  expect(result.current.renaming).toBe("session:a:1");
  act(() => {
    result.current.actions.startRenaming("session:a:2");
  });
  expect(result.current.renaming).toBe("session:a:2");

  act(() => {
    result.current.actions.stopRenaming("session:a:2");
  });
  expect(result.current.renaming).toBeNull();
});

it("keeps the rename under way when another one stops", () => {
  const { result } = sidebar();
  act(() => {
    result.current.actions.startRenaming("session:a:2");
  });

  act(() => {
    result.current.actions.stopRenaming("session:a:1");
  });

  expect(result.current.renaming).toBe("session:a:2");
});

it("selects a row and expands a task in one move", () => {
  const { result } = sidebar();

  act(() => {
    result.current.actions.navigate({
      selected: "task:a",
      expand: "task:a",
      collapse: null,
    });
  });

  expect(result.current.selected).toBe("task:a");
  expect([...result.current.expanded]).toEqual(["task:a"]);
});

it("collapses a task and keeps the other expanded ones", () => {
  const { result } = sidebar();
  act(() => {
    result.current.actions.navigate({
      selected: null,
      expand: "task:a",
      collapse: null,
    });
  });
  act(() => {
    result.current.actions.navigate({
      selected: null,
      expand: "task:b",
      collapse: null,
    });
  });

  act(() => {
    result.current.actions.navigate({
      selected: "task:b",
      expand: null,
      collapse: "task:a",
    });
  });

  expect([...result.current.expanded]).toEqual(["task:b"]);
  expect(result.current.selected).toBe("task:b");
});

it("remembers a row the user folded, so a run open by default stays folded until it is expanded again", () => {
  const { result } = sidebar();
  const run = "run:a/r";

  act(() => {
    result.current.actions.navigate({
      selected: run,
      expand: null,
      collapse: run,
    });
  });
  expect([...result.current.folded]).toEqual([run]);

  act(() => {
    result.current.actions.navigate({
      selected: run,
      expand: run,
      collapse: null,
    });
  });
  expect([...result.current.folded]).toEqual([]);
  expect([...result.current.expanded]).toEqual([run]);
});

it("aims the row menu at a point without moving the selection", () => {
  const { result } = renderHook(() => ({
    menu: store.useRowMenu(),
    selected: store.useSelectedRow(),
    actions: store.useSidebarActions(),
  }));
  act(() => {
    result.current.actions.navigate({
      selected: "task:a",
      expand: null,
      collapse: null,
    });
  });

  act(() => {
    result.current.actions.openMenu({ key: "task:b", x: 40, y: 120 });
  });
  expect(result.current.menu).toEqual({ key: "task:b", x: 40, y: 120 });
  expect(result.current.selected).toBe("task:a");

  act(() => {
    result.current.actions.closeMenu();
  });
  expect(result.current.menu).toBeNull();
  expect(result.current.selected).toBe("task:a");
});

it("keeps the folds of the groups and of the automations, and of nothing else", async () => {
  localStorage.clear();
  const { result } = sidebar();
  act(() => {
    for (const collapse of ["label:tasks", "automation:a", "task:a"]) {
      result.current.actions.navigate({
        selected: null,
        expand: null,
        collapse,
      });
    }
  });

  vi.resetModules();
  store = await import("~/features/sidebar/stores/sidebar");
  const { result: reread } = sidebar();

  expect([...reread.current.folded]).toEqual(["label:tasks", "automation:a"]);
  localStorage.clear();
});
