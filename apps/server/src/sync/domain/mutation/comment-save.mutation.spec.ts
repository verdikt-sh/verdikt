import { SYNC_COMMENT_BODY_MAX } from "@repo/server-contract/sync.contract";
import { describe, expect, it } from "vitest";

import { CommentSaveReader } from "~/sync/domain/mutation/comment-save.mutation";

const THREAD_ID = "01970000-0000-7000-8000-000000000002";

const COMMENT_ID = "01970000-0000-7000-8000-000000000003";

function commentArgs(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: COMMENT_ID,
    visibility: "organization",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    threadId: THREAD_ID,
    body: "Looks good",
    editedAt: null,
    ...overrides,
  };
}

describe("a comment.save mutation", () => {
  const reader = new CommentSaveReader();

  it("reads a whole comment and targets its row under its thread", () => {
    expect(reader.read(commentArgs())).toEqual({
      name: "comment.save",
      args: commentArgs(),
      target: { table: "comment", id: COMMENT_ID },
      parent: { table: "comment_thread", id: THREAD_ID, attach: "reader" },
    });
  });

  it("accepts the longest body and refuses one more character", () => {
    expect(
      reader.read(commentArgs({ body: "b".repeat(SYNC_COMMENT_BODY_MAX) })),
    ).not.toBeNull();
    expect(
      reader.read(commentArgs({ body: "b".repeat(SYNC_COMMENT_BODY_MAX + 1) })),
    ).toBeNull();
  });

  it("leaves a body empty only on a deleted comment", () => {
    expect(reader.read(commentArgs({ body: "" }))).toBeNull();
    expect(
      reader.read(
        commentArgs({ body: "", deletedAt: "2026-11-02T10:00:00.000Z" }),
      ),
    ).not.toBeNull();
  });

  it("refuses a thread id that is not a UUID", () => {
    expect(reader.read(commentArgs({ threadId: "thread-1" }))).toBeNull();
  });
});
