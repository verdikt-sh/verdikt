import type { UnreadComments, UnreadCommentThread } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useCommentReads } from "~/api/comment-reads.mutations";
import { unreadCommentsQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  markRead: vi.fn<(input: unknown) => Promise<null>>(),
  markAllRead: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    comment: { markRead: host.markRead, markAllRead: host.markAllRead },
  });
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const OTHER_TASK_ID = "0190a4c0-0000-7000-8000-000000000002";

let queryClient: QueryClient;

function unread(threadId: string, taskId: string): UnreadCommentThread {
  return { threadId, taskId, path: "plan.md", unread: 1, firstUnreadId: "c1" };
}

const MINE = unread("t1", TASK_ID);
const OTHER = unread("t2", OTHER_TASK_ID);

beforeEach(() => {
  host.markRead.mockReset();
  host.markAllRead.mockReset();
  queryClient = new QueryClient();
  queryClient.setQueryData<UnreadComments>(unreadCommentsQuery().queryKey, {
    threads: [MINE, OTHER],
  });
});

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function reads() {
  return renderHook(() => useCommentReads(), { wrapper }).result;
}

function shown(): UnreadComments | undefined {
  return queryClient.getQueryData(unreadCommentsQuery().queryKey);
}

it("marks the comments of a task read while a read in another task waits, and keeps the reads of one task in order", async () => {
  const first = Promise.withResolvers<null>();
  host.markRead.mockReturnValue(first.promise);
  host.markAllRead.mockResolvedValue(null);
  const result = reads();

  act(() => {
    result.current.markRead({ taskId: TASK_ID, threadId: "t1", upTo: "c1" });
    result.current.markAllRead({ taskId: TASK_ID, path: null });
    result.current.markAllRead({ taskId: OTHER_TASK_ID, path: null });
  });

  await vi.waitFor(() => {
    expect(host.markAllRead.mock.calls).toEqual([
      [{ taskId: OTHER_TASK_ID, path: null }],
    ]);
  });
  expect(host.markRead).toHaveBeenCalledExactlyOnceWith({
    threadId: "t1",
    upTo: "c1",
  });
  act(() => {
    first.resolve(null);
  });
  await vi.waitFor(() => {
    expect(host.markAllRead).toHaveBeenLastCalledWith({
      taskId: TASK_ID,
      path: null,
    });
  });
});

it("shows unread again only the comments whose read the host refused", async () => {
  const refused = Promise.withResolvers<null>();
  host.markRead.mockReturnValue(refused.promise);
  host.markAllRead.mockReturnValue(new Promise(() => undefined));
  const result = reads();
  act(() => {
    result.current.markRead({ taskId: TASK_ID, threadId: "t1", upTo: "c1" });
    result.current.markAllRead({ taskId: OTHER_TASK_ID, path: null });
  });
  await vi.waitFor(() => {
    expect(shown()).toEqual({ threads: [] });
  });

  await act(async () => {
    refused.reject(new Error("refused"));
    await refused.promise.catch(() => null);
  });

  await vi.waitFor(() => {
    expect(shown()).toEqual({ threads: [MINE] });
  });
});
