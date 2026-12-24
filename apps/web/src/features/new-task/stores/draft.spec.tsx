import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as DraftStore from "~/features/new-task/stores/draft";

let store: typeof DraftStore;

async function loadStore(): Promise<void> {
  vi.resetModules();
  store = await import("~/features/new-task/stores/draft");
}

function draft() {
  return renderHook(() => ({
    text: store.useDraft(),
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
    result.current.actions.change("Fix the");
  });
  act(() => {
    result.current.actions.change("Fix the login");
  });

  expect(result.current.text).toBe("Fix the login");
  expect(localStorage.getItem("verdikt:new-task-draft")).toBe("Fix the login");
  await loadStore();
  expect(draft().result.current.text).toBe("Fix the login");
});

it("is emptied by a launch, in the page and in the storage", () => {
  const { result } = draft();
  act(() => {
    result.current.actions.change("Fix the login");
  });

  act(() => {
    result.current.actions.clear();
  });

  expect(result.current.text).toBe("");
  expect(localStorage.getItem("verdikt:new-task-draft")).toBeNull();
});

it("gives back a prompt the host refused, unless something new was typed since", () => {
  const { result } = draft();

  act(() => {
    result.current.actions.restore("Fix the login");
  });
  expect(result.current.text).toBe("Fix the login");
  expect(localStorage.getItem("verdikt:new-task-draft")).toBe("Fix the login");

  act(() => {
    result.current.actions.change("Dark mode");
  });
  act(() => {
    result.current.actions.restore("Fix the login");
  });
  expect(result.current.text).toBe("Dark mode");
});
