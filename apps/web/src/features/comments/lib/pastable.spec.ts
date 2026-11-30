import type { Session, Task } from "@repo/sdk";
import { expect, it } from "vitest";

import { pasteChoicesOf } from "~/features/comments/lib/pastable";

const COLLEAGUE = { taskId: "colleague", owner: "member" } as const;

function session(id: string, state: Session["state"]): Session {
  return {
    id,
    title: id,
    status: "idle",
    markedUnread: false,
    state,
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
  };
}

function task(id: string, sessions: Session[]): Task {
  return {
    id,
    title: `Task ${id}`,
    pinned: false,
    pickedUp: null,
    sessions,
    repoName: "platform",
    branch: null,
    worktree: { status: "ready", path: "/repos/platform", failure: null },
    state: "on",
  };
}

const TASKS = [
  task("a", [session("a1", "on"), session("a2", "off")]),
  task("b", [session("b1", "on")]),
];

it("offers every session of my own task, without its title, the ones that are off not pastable", () => {
  expect(pasteChoicesOf(TASKS, { taskId: "a", owner: "me" })).toEqual([
    {
      session: session("a1", "on"),
      taskId: "a",
      taskTitle: null,
      pastable: true,
    },
    {
      session: session("a2", "off"),
      taskId: "a",
      taskTitle: null,
      pastable: false,
    },
  ]);
});

it("offers only my own task's sessions on my document while the task list is loading", () => {
  expect(pasteChoicesOf([], { taskId: "a", owner: "me" })).toEqual([]);
});

it("offers no other task's session on my own document missing from the list", () => {
  expect(pasteChoicesOf(TASKS, { taskId: "archived", owner: "me" })).toEqual(
    [],
  );
});

it("offers the live sessions of all my tasks, each with its task, on a colleague's document", () => {
  expect(pasteChoicesOf(TASKS, COLLEAGUE)).toEqual([
    {
      session: session("a1", "on"),
      taskId: "a",
      taskTitle: "Task a",
      pastable: true,
    },
    {
      session: session("b1", "on"),
      taskId: "b",
      taskTitle: "Task b",
      pastable: true,
    },
  ]);
});

it("offers the live sessions of my tasks on a colleague's document even when its id is one of mine", () => {
  expect(
    pasteChoicesOf(TASKS, { taskId: "a", owner: "member" }).map(
      ({ session: { id } }) => id,
    ),
  ).toEqual(["a1", "b1"]);
});

it("offers nothing on a colleague's document when none of my sessions is live", () => {
  expect(
    pasteChoicesOf([task("a", [session("a1", "off")])], COLLEAGUE),
  ).toEqual([]);
});
