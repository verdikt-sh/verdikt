import { describe, expect, it } from "vitest";

import { CommentThreadResolveReader } from "~/sync/domain/mutation/comment-thread-resolve.mutation";

const THREAD_ID = "01970000-0000-7000-8000-000000000002";

function resolveArgs(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: THREAD_ID,
    resolvedAt: "2026-11-02T10:00:00.000Z",
    updatedAt: "2026-11-02T10:00:00.000Z",
    ...overrides,
  };
}

describe("a commentThread.resolve mutation", () => {
  const reader = new CommentThreadResolveReader();

  it("targets the thread it resolves and needs that thread to be seen", () => {
    expect(reader.read(resolveArgs())).toEqual({
      name: "commentThread.resolve",
      args: resolveArgs(),
      target: { table: "comment_thread", id: THREAD_ID },
      parent: { table: "comment_thread", id: THREAD_ID, attach: "reader" },
    });
  });

  it("reopens a thread with no resolution instant", () => {
    expect(reader.read(resolveArgs({ resolvedAt: null }))?.args).toEqual(
      resolveArgs({ resolvedAt: null }),
    );
  });

  it("refuses a thread id that is not a UUID or a missing update instant", () => {
    expect(reader.read(resolveArgs({ id: "thread-1" }))).toBeNull();
    expect(reader.read(resolveArgs({ updatedAt: null }))).toBeNull();
  });
});
