import {
  SYNC_ANCHOR_CONTEXT_MAX,
  SYNC_PATH_MAX,
} from "@repo/server-contract/sync.contract";
import { describe, expect, it } from "vitest";

import { CommentThreadSaveReader } from "~/sync/domain/mutation/comment-thread-save.mutation";

const TASK_ID = "01970000-0000-7000-8000-000000000001";

const THREAD_ID = "01970000-0000-7000-8000-000000000002";

function threadArgs(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: THREAD_ID,
    visibility: "organization",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    deletedAt: null,
    taskId: TASK_ID,
    path: "docs/plan.md",
    anchor: { unit: "block", exact: "The plan", prefix: null, suffix: "." },
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  };
}

describe("a commentThread.save mutation", () => {
  const reader = new CommentThreadSaveReader();

  it("reads a whole thread and targets its row under its task", () => {
    expect(reader.read(threadArgs())).toEqual({
      name: "commentThread.save",
      args: threadArgs(),
      target: { table: "comment_thread", id: THREAD_ID },
      parent: { table: "task", id: TASK_ID, attach: "reader" },
    });
  });

  it("comments a Markdown document only, whatever the case of its extension", () => {
    expect(reader.read(threadArgs({ path: "README.MD" }))).not.toBeNull();
    expect(reader.read(threadArgs({ path: "src/main.ts" }))).toBeNull();
    expect(reader.read(threadArgs({ path: "notes.md.bak" }))).toBeNull();
  });

  it("accepts the deletion of a withdrawn thread, whose path and passage are blanked", () => {
    expect(
      reader.read(
        threadArgs({
          deletedAt: "2026-11-02T10:00:00.000Z",
          path: "….md",
          anchor: { unit: "block", exact: "…", prefix: null, suffix: null },
        }),
      ),
    ).not.toBeNull();
  });

  it("accepts the longest path and anchor context, and refuses one more character", () => {
    const longestPath = `${"p".repeat(SYNC_PATH_MAX - 3)}.md`;
    const context = "c".repeat(SYNC_ANCHOR_CONTEXT_MAX);
    expect(
      reader.read(
        threadArgs({
          path: longestPath,
          anchor: {
            unit: "code",
            exact: "x",
            prefix: context,
            suffix: context,
          },
        }),
      ),
    ).not.toBeNull();
    expect(reader.read(threadArgs({ path: `p${longestPath}` }))).toBeNull();
    expect(
      reader.read(
        threadArgs({
          anchor: {
            unit: "code",
            exact: "x",
            prefix: `${context}c`,
            suffix: null,
          },
        }),
      ),
    ).toBeNull();
  });

  it("reads an anchor unit a newer app sends as a block, which its exact text still finds", () => {
    const anchor = { unit: "page", exact: "x", prefix: null, suffix: null };
    expect(reader.read(threadArgs({ anchor }))?.args).toEqual(
      threadArgs({ anchor: { ...anchor, unit: "block" } }),
    );
  });

  it("refuses an empty anchor and a task id that is not a UUID", () => {
    expect(
      reader.read(
        threadArgs({
          anchor: { unit: "block", exact: "", prefix: null, suffix: null },
        }),
      ),
    ).toBeNull();
    expect(reader.read(threadArgs({ taskId: "task-1" }))).toBeNull();
    expect(reader.read(threadArgs({ resolvedBy: "" }))).toBeNull();
  });
});
