import type { Comment, CommentThread } from "@repo/sdk";
import { expect, it } from "vitest";

import type { AnchoredThread } from "~/lib/comment-anchor";
import {
  isLastCommentLeft,
  neighbourOf,
  outdatedThreads,
  resolvedThreads,
  threadsOfLine,
  threadsOfUnit,
  visibleThreads,
  withDeleted,
  withDeleteReverted,
  withEdit,
  withEditReverted,
  withoutComment,
  withoutThread,
  withReply,
  withResolutionReverted,
  withResolved,
  withThread,
} from "~/lib/comment-threads";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const ALICE = { id: "0190a4c0-0000-7000-8000-0000000000a1", name: "Alice" };
const BOB = { id: "0190a4c0-0000-7000-8000-0000000000b2", name: "Bob" };
const LATER = "2026-11-20T11:00:00.000Z";

function commentOf(id: string, body: string): Comment {
  return {
    writtenWith: null,
    id,
    author: ALICE,
    body,
    createdAt: "2026-11-20T10:00:00.000Z",
    editedAt: null,
    deleted: false,
  };
}

function threadOf(id: string, resolvedAt: string | null = null): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt,
    comments: [commentOf(`${id}-c1`, "First")],
  };
}

function placedAt(block: number, unit: number): AnchoredThread {
  return {
    placement: { block, unit, start: 0, end: 4 },
    source: { line: block + 1, columns: null },
  };
}

it("gives the threads of the selected thread's unit, in list order", () => {
  const threads = [threadOf("t1"), threadOf("t2"), threadOf("t3")];
  const placed = new Map([
    ["t1", placedAt(2, 1)],
    ["t2", placedAt(2, 0)],
    ["t3", placedAt(2, 1)],
  ]);

  const shown = threadsOfUnit({ threads, placed, selected: "t3" });

  expect(shown.map(({ id }) => id)).toEqual(["t1", "t3"]);
});

it("gives the thread after the one resolved, else the one before, else none", () => {
  const shown = [threadOf("t1"), threadOf("t2"), threadOf("t3")];

  expect(neighbourOf(shown, "t2")).toBe("t3");
  expect(neighbourOf(shown, "t3")).toBe("t2");
  expect(neighbourOf([threadOf("t1")], "t1")).toBeNull();
  expect(neighbourOf(shown, "gone")).toBeNull();
});

it("gives no thread while the selected one is not placed", () => {
  const threads = [threadOf("t1"), threadOf("t2")];
  const placed = new Map([
    ["t1", null],
    ["t2", placedAt(0, 0)],
  ]);

  expect(threadsOfUnit({ threads, placed, selected: "t1" })).toEqual([]);
  expect(threadsOfUnit({ threads, placed, selected: "t9" })).toEqual([]);
});

function placedOnLine(block: number, line: number): AnchoredThread {
  return {
    placement: { block, unit: 0, start: 0, end: 4 },
    source: { line, columns: null },
  };
}

it("gives the threads on the selected thread's source line, in list order", () => {
  const threads = [threadOf("t1"), threadOf("t2"), threadOf("t3")];
  const placed = new Map([
    ["t1", placedOnLine(0, 4)],
    ["t2", placedOnLine(1, 4)],
    ["t3", placedOnLine(1, 5)],
  ]);

  const shown = threadsOfLine({ threads, placed, selected: "t2" });

  expect(shown.map(({ id }) => id)).toEqual(["t1", "t2"]);
});

it("leaves outdated threads out of a line, and gives none for an unplaced selection", () => {
  const threads = [threadOf("t1"), threadOf("t2")];
  const placed = new Map([
    ["t1", null],
    ["t2", placedOnLine(0, 1)],
  ]);

  expect(
    threadsOfLine({ threads, placed, selected: "t2" }).map(({ id }) => id),
  ).toEqual(["t2"]);
  expect(threadsOfLine({ threads, placed, selected: "t1" })).toEqual([]);
  expect(threadsOfLine({ threads, placed, selected: "t9" })).toEqual([]);
});

it("adds a reply at the end of its thread only", () => {
  const list = { threads: [threadOf("t1"), threadOf("t2")] };
  const reply = commentOf("t1-c2", "Agreed");

  const next = withReply(list, { threadId: "t1", comment: reply });

  expect(next.threads[0]?.comments.map(({ body }) => body)).toEqual([
    "First",
    "Agreed",
  ]);
  expect(next.threads[1]).toBe(list.threads[1]);
  expect(list.threads[0]?.comments).toHaveLength(1);
});

it("removes a comment from its thread only", () => {
  const list = withReply(
    { threads: [threadOf("t1"), threadOf("t2")] },
    { threadId: "t1", comment: commentOf("t1-c2", "Agreed") },
  );

  const next = withoutComment(list, { threadId: "t1", commentId: "t1-c2" });

  expect(next.threads[0]?.comments.map(({ id }) => id)).toEqual(["t1-c1"]);
  expect(next.threads[1]).toBe(list.threads[1]);
});

it("adds a thread at the end once, and takes it back", () => {
  const list = { threads: [threadOf("t1")] };
  const added = withThread(withThread(list, threadOf("t2")), threadOf("t2"));

  expect(added.threads.map(({ id }) => id)).toEqual(["t1", "t2"]);
  expect(withoutThread(added, "t2").threads.map(({ id }) => id)).toEqual([
    "t1",
  ]);
});

function byBob(comment: Comment): Comment {
  return { ...comment, author: BOB };
}

function withComments(
  thread: CommentThread,
  comments: readonly Comment[],
): CommentThread {
  return { ...thread, comments: [...comments] };
}

it("in solo, shows the threads I started with my comments only", () => {
  const mine = withComments(threadOf("t1"), [
    commentOf("c1", "Mine"),
    byBob(commentOf("c2", "His")),
    commentOf("c3", "Mine again"),
  ]);
  const his = withComments(threadOf("t2"), [byBob(commentOf("c4", "His"))]);
  const resolved = threadOf("t3", LATER);
  const list = { threads: [mine, his, resolved] };

  expect(visibleThreads(list, ALICE.id)).toEqual([
    withComments(mine, [
      commentOf("c1", "Mine"),
      commentOf("c3", "Mine again"),
    ]),
  ]);
  expect(visibleThreads(list, null)).toEqual([mine, his]);
});

it("gives the resolved threads in list order, with the same solo filter", () => {
  const first = threadOf("t1", LATER);
  const open = threadOf("t2");
  const his = withComments(threadOf("t3", LATER), [
    byBob(commentOf("c4", "His")),
  ]);
  const last = withComments(threadOf("t4", LATER), [
    commentOf("c5", "Mine"),
    byBob(commentOf("c6", "His")),
  ]);
  const list = { threads: [first, open, his, last] };

  expect(resolvedThreads(list, null)).toEqual([first, his, last]);
  expect(resolvedThreads(list, ALICE.id)).toEqual([
    first,
    withComments(last, [commentOf("c5", "Mine")]),
  ]);
});

it("gives as outdated the threads whose placement is null", () => {
  const threads = [threadOf("t1"), threadOf("t2"), threadOf("t3")];
  const placed = new Map([
    ["t1", placedAt(0, 0)],
    ["t2", null],
  ]);

  expect(outdatedThreads({ threads, placed })).toEqual([threads[1]]);
});

it("edits one comment's body and marks it edited", () => {
  const list = { threads: [threadOf("t1"), threadOf("t2")] };

  const edited = withEdit(list, {
    threadId: "t2",
    commentId: "t2-c1",
    body: "Changed",
    at: LATER,
  });

  expect(edited.threads[0]).toBe(list.threads[0]);
  expect(edited.threads[1]?.comments[0]).toMatchObject({
    body: "Changed",
    editedAt: LATER,
  });
});

it("keeps a deleted comment only when a later one lives, and drops an empty thread", () => {
  const thread = withComments(threadOf("t1"), [
    commentOf("c1", "First"),
    commentOf("c2", "Second"),
  ]);
  const list = { threads: [thread, threadOf("t2")] };

  const first = withDeleted(list, { threadId: "t1", commentId: "c1" });
  expect(first.threads[0]?.comments.map(({ deleted }) => deleted)).toEqual([
    true,
    false,
  ]);

  const both = withDeleted(first, { threadId: "t1", commentId: "c2" });
  expect(both.threads.map(({ id }) => id)).toEqual(["t2"]);

  const last = withDeleted(list, { threadId: "t1", commentId: "c2" });
  expect(last.threads[0]?.comments.map(({ id }) => id)).toEqual(["c1"]);
});

it("says a comment is the last one left when every other comment of its thread is deleted", () => {
  const thread = withComments(threadOf("t1"), [
    { ...commentOf("c1", "First"), deleted: true },
    commentOf("c2", "Second"),
    commentOf("c3", "Third"),
  ]);

  expect(isLastCommentLeft(thread, "c2")).toBe(false);
  expect(isLastCommentLeft(thread, "c1")).toBe(false);

  const alone = withDeleted(
    { threads: [thread] },
    { threadId: "t1", commentId: "c3" },
  ).threads[0];
  expect(alone === undefined ? null : isLastCommentLeft(alone, "c2")).toBe(
    true,
  );
});

it("resolves and reopens a thread", () => {
  const list = { threads: [threadOf("t1")] };

  const resolved = withResolved(list, { threadId: "t1", at: LATER });
  expect(resolved.threads[0]?.resolvedAt).toBe(LATER);
  expect(
    withResolved(resolved, { threadId: "t1", at: null }).threads[0]?.resolvedAt,
  ).toBeNull();
});

it("reverts an edit on its comment only, keeping a later resolve", () => {
  const before = { threads: [threadOf("t1")] };
  const edited = withEdit(before, {
    threadId: "t1",
    commentId: "t1-c1",
    body: "Changed",
    at: LATER,
  });
  const resolved = withResolved(edited, { threadId: "t1", at: LATER });

  const reverted = withEditReverted(resolved, {
    before,
    threadId: "t1",
    commentId: "t1-c1",
  });

  expect(reverted.threads[0]).toEqual(threadOf("t1", LATER));
});

it("reverts a resolve on its state only, keeping a later edit", () => {
  const before = { threads: [threadOf("t1")] };
  const resolved = withResolved(before, { threadId: "t1", at: LATER });
  const edit = {
    threadId: "t1",
    commentId: "t1-c1",
    body: "Changed",
    at: LATER,
  };
  const edited = withEdit(resolved, edit);

  const reverted = withResolutionReverted(edited, { before, threadId: "t1" });

  expect(reverted).toEqual(withEdit(before, edit));
  expect(withResolutionReverted(edited, { before, threadId: "t9" })).toBe(
    edited,
  );
});

it("reverts a delete on its comment only, keeping later edits and replies", () => {
  const thread = withComments(threadOf("t1"), [
    { ...commentOf("c0", "Gone"), deleted: true },
    commentOf("c1", "First"),
    commentOf("c2", "Second"),
  ]);
  const before = { threads: [thread] };
  const deleted = withDeleted(before, { threadId: "t1", commentId: "c2" });
  const reply = commentOf("c3", "Later");
  const changed = withReply(
    withEdit(deleted, {
      threadId: "t1",
      commentId: "c1",
      body: "New",
      at: LATER,
    }),
    { threadId: "t1", comment: reply },
  );

  const reverted = withDeleteReverted(changed, {
    before,
    threadId: "t1",
    commentId: "c2",
  });

  expect(reverted.threads[0]?.comments).toEqual([
    { ...commentOf("c0", "Gone"), deleted: true },
    { ...commentOf("c1", "New"), editedAt: LATER },
    commentOf("c2", "Second"),
    reply,
  ]);
});

it("puts back in place a thread its delete removed", () => {
  const before = { threads: [threadOf("t1"), threadOf("t2"), threadOf("t3")] };
  const gone = withDeleted(before, { threadId: "t2", commentId: "t2-c1" });

  expect(
    withDeleteReverted(gone, { before, threadId: "t2", commentId: "t2-c1" }),
  ).toEqual(before);
});
