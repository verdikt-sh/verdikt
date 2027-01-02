import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as DraftStore from "~/features/new-task/stores/draft";

let store: typeof DraftStore;

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

async function loadStore(): Promise<void> {
  vi.resetModules();
  store = await import("~/features/new-task/stores/draft");
}

function draft(space: string | null = null) {
  return renderHook(() => ({
    text: store.useDraft(space),
    actions: store.useDraftActions(),
  }));
}

beforeEach(async () => {
  localStorage.clear();
  await loadStore();
});

it("starts empty when nothing was typed before", () => {
  expect(draft().result.current.text).toBe("");
});

it("keeps each keystroke at once, so the draft comes back when the page loads again", async () => {
  const { result } = draft();

  act(() => {
    result.current.actions.change(null, "Fix the");
  });
  act(() => {
    result.current.actions.change(null, "Fix the login");
  });

  expect(result.current.text).toBe("Fix the login");
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Fix the login",
  );
  await loadStore();
  expect(draft().result.current.text).toBe("Fix the login");
});

it("keeps what is typed in one space out of the others", () => {
  const { result: personal } = draft(null);
  const { result: northwind } = draft(NORTHWIND);

  act(() => {
    personal.current.actions.change(null, "Fix the login");
  });
  act(() => {
    northwind.current.actions.change(NORTHWIND, "Dark mode");
  });

  expect(personal.current.text).toBe("Fix the login");
  expect(northwind.current.text).toBe("Dark mode");
});

it("is emptied by a launch, in the page and in the storage", () => {
  const { result } = draft();
  act(() => {
    result.current.actions.change(null, "Fix the login");
  });

  act(() => {
    result.current.actions.clear(null);
  });

  expect(result.current.text).toBe("");
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBeNull();
});

it("gives back a prompt the host refused, unless something new was typed since", () => {
  const { result } = draft();

  act(() => {
    result.current.actions.restore(null, "Fix the login");
  });
  expect(result.current.text).toBe("Fix the login");
  expect(localStorage.getItem("verdikt:new-task-draft:personal")).toBe(
    "Fix the login",
  );

  act(() => {
    result.current.actions.change(null, "Dark mode");
  });
  act(() => {
    result.current.actions.restore(null, "Fix the login");
  });
  expect(result.current.text).toBe("Dark mode");
});
