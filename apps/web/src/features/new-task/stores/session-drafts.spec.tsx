import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as SessionDraftStore from "~/features/new-task/stores/session-drafts";

const KEY = "verdikt:new-session-drafts";

let store: typeof SessionDraftStore;

async function loadStore(): Promise<void> {
  vi.resetModules();
  store = await import("~/features/new-task/stores/session-drafts");
}

function draftOf(taskId: string) {
  return renderHook(() => ({
    text: store.useSessionDraft(taskId),
    actions: store.useSessionDraftActions(),
  }));
}

beforeEach(async () => {
  localStorage.clear();
  await loadStore();
});

it("starts empty for a task nothing was typed for", () => {
  expect(draftOf("task-a").result.current.text).toBe("");
});

it("keeps one draft per task, each keystroke at once, so it comes back when the page loads again", async () => {
  const { result: a } = draftOf("task-a");
  const { result: b } = draftOf("task-b");

  act(() => {
    a.current.actions.change("task-a", "Add a test");
  });
  act(() => {
    b.current.actions.change("task-b", "Dark mode");
  });

  expect(a.current.text).toBe("Add a test");
  expect(b.current.text).toBe("Dark mode");
  expect(localStorage.getItem(KEY)).toContain("Add a test");
  await loadStore();
  expect(draftOf("task-a").result.current.text).toBe("Add a test");
  expect(draftOf("task-b").result.current.text).toBe("Dark mode");
});

it("empties only the draft of the task a session was created from", () => {
  const { result: a } = draftOf("task-a");
  const { result: b } = draftOf("task-b");
  act(() => {
    a.current.actions.change("task-a", "Add a test");
    a.current.actions.change("task-b", "Dark mode");
  });

  act(() => {
    a.current.actions.clear("task-a");
  });

  expect(a.current.text).toBe("");
  expect(b.current.text).toBe("Dark mode");
});

it("gives back a prompt the host refused, unless something new was typed since for that task", () => {
  const { result } = draftOf("task-a");

  act(() => {
    result.current.actions.restore("task-a", "Add a test");
  });
  expect(result.current.text).toBe("Add a test");

  act(() => {
    result.current.actions.change("task-a", "Dark mode");
  });
  act(() => {
    result.current.actions.restore("task-a", "Add a test");
  });
  expect(result.current.text).toBe("Dark mode");
});
