import type { CreateCommentThreadProps } from "@repo/core/modules/comment/commands/create-comment-thread/create-comment-thread.command";
import {
  toCommentThread,
  toDeletedComment,
  toOpenCommentCounts,
} from "@repo/host/rpc/mappers/comment.mapper";
import type { CommentAnchor } from "@repo/sdk";
import { describe, expect, expectTypeOf, it } from "vitest";

const AT = new Date("2026-11-14T10:00:00.000Z");
const EDITED = new Date("2026-11-14T11:00:00.000Z");

describe("the comment mapper", () => {
  it("carries the same anchor as the core", () => {
    expectTypeOf<CommentAnchor>().toEqualTypeOf<
      CreateCommentThreadProps["anchor"]
    >();
  });

  it("gives every date of a thread as ISO text", () => {
    const thread = toCommentThread({
      id: "0190a3c2-7b1e-7c00-8000-0000000000b1",
      taskId: "0190a3c2-7b1e-7c00-8000-0000000000c1",
      path: "docs/plan.md",
      anchor: { unit: "change", exact: "+ x", prefix: null, suffix: "" },
      createdAt: AT,
      resolvedAt: EDITED,
      comments: [
        {
          writtenWith: null,
          id: "0190a3c2-7b1e-7c00-8000-0000000000b2",
          author: {
            id: "0190a3c2-7b1e-7c00-8000-0000000000a2",
            name: "Alex Martin",
          },
          body: "",
          createdAt: AT,
          editedAt: EDITED,
          deleted: true,
        },
      ],
    });

    expect([
      thread.createdAt,
      thread.resolvedAt,
      thread.comments[0]?.editedAt,
    ]).toEqual([
      "2026-11-14T10:00:00.000Z",
      "2026-11-14T11:00:00.000Z",
      "2026-11-14T11:00:00.000Z",
    ]);
    expect(thread.anchor).toEqual({
      unit: "change",
      exact: "+ x",
      prefix: null,
      suffix: "",
    });
  });

  it("gives no thread for a deletion that took the thread with it", () => {
    expect(toDeletedComment({ thread: null })).toEqual({ thread: null });
  });

  it("gives the open count of each document as it is", () => {
    expect(
      toOpenCommentCounts({
        counts: [
          { path: "README.md", open: 1 },
          { path: "docs/plan.md", open: 3 },
        ],
      }),
    ).toEqual({
      counts: [
        { path: "README.md", open: 1 },
        { path: "docs/plan.md", open: 3 },
      ],
    });
  });
});
