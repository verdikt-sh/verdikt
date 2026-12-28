import type {
  CommentAuthor,
  CommentThread,
  CommentThreadList,
  OpenCommentCounts,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  useCommentAuthor,
  useCommentThreads,
  useOpenCommentCounts,
} from "~/api/comment.queries";

const host = vi.hoisted(() => ({
  countOpen: vi.fn<(input: unknown) => Promise<OpenCommentCounts>>(),
  listThreads: vi.fn<(input: unknown) => Promise<CommentThreadList>>(),
  author: vi.fn<() => Promise<CommentAuthor>>(),
  server: vi.fn<() => Promise<{ connections: never[]; shown: null }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    comment: {
      countOpen: host.countOpen,
      listThreads: host.listThreads,
      author: host.author,
    },
    server: { get: host.server },
  });
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.countOpen.mockReset();
  host.listThreads.mockReset();
  host.author.mockReset();
  host.author.mockReturnValue(new Promise(() => undefined));
  host.server.mockReset();
  host.server.mockReturnValue(new Promise(() => undefined));
});

function threadOf(id: string, resolvedAt: string | null): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt,
    comments: [],
  };
}

it("gives the open threads of each document of the task, by path", async () => {
  host.countOpen.mockResolvedValue({
    counts: [
      { path: ".verdikt/tasks/fix-the-login/plan.md", open: 2 },
      { path: "README.md", open: 1 },
    ],
  });

  const { result } = renderHook(() => useOpenCommentCounts(TASK_ID), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current.size).toBe(2);
  });
  expect(host.countOpen).toHaveBeenCalledWith({ taskId: TASK_ID });
  expect(result.current.get(".verdikt/tasks/fix-the-login/plan.md")).toBe(2);
  expect(result.current.get("README.md")).toBe(1);
});

it("gives no count while the host has not answered", () => {
  host.countOpen.mockReturnValue(new Promise(() => undefined));

  const { result } = renderHook(() => useOpenCommentCounts(TASK_ID), {
    wrapper,
  });

  expect(result.current.size).toBe(0);
});

it("gives no count when the host refuses", async () => {
  host.countOpen.mockRejectedValue(new Error("refused"));

  const { result } = renderHook(() => useOpenCommentCounts(TASK_ID), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(host.countOpen).toHaveBeenCalledOnce();
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(result.current.size).toBe(0);
});

it("gives the open threads of one document", async () => {
  const open = threadOf("0190a4c0-0000-7000-8000-000000000071", null);
  const resolved = threadOf(
    "0190a4c0-0000-7000-8000-000000000072",
    "2026-11-20T11:00:00.000Z",
  );
  host.listThreads.mockResolvedValue({ threads: [open, resolved] });

  const { result } = renderHook(() => useCommentThreads(TASK_ID, "plan.md"), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current).toEqual([open]);
  });
  expect(host.listThreads).toHaveBeenCalledWith({
    taskId: TASK_ID,
    path: "plan.md",
  });
});

it("gives the author once the host answers, and nothing before", async () => {
  const author = { id: "0190a4c0-0000-7000-8000-0000000000a1", name: "Ada" };
  const answer = Promise.withResolvers<CommentAuthor>();
  host.author.mockReturnValue(answer.promise);

  const { result } = renderHook(() => useCommentAuthor(), { wrapper });

  expect(result.current).toBeNull();
  answer.resolve(author);
  await vi.waitFor(() => {
    expect(result.current).toEqual(author);
  });
});

function commentBy(id: string, author: CommentAuthor) {
  return {
    id,
    author,
    body: "A word",
    writtenWith: null,
    createdAt: "2026-11-20T10:00:00.000Z",
    editedAt: null,
    deleted: false,
  };
}

it("in solo, gives only the threads I started, with my comments", async () => {
  const ada = { id: "0190a4c0-0000-7000-8000-0000000000a1", name: "Ada" };
  const bob = { id: "0190a4c0-0000-7000-8000-0000000000b2", name: "Bob" };
  const mine = {
    ...threadOf("0190a4c0-0000-7000-8000-000000000071", null),
    comments: [
      commentBy("0190a4c0-0000-7000-8000-0000000000c1", ada),
      commentBy("0190a4c0-0000-7000-8000-0000000000c2", bob),
    ],
  };
  const his = {
    ...threadOf("0190a4c0-0000-7000-8000-000000000072", null),
    comments: [commentBy("0190a4c0-0000-7000-8000-0000000000c3", bob)],
  };
  host.listThreads.mockResolvedValue({ threads: [mine, his] });
  host.author.mockResolvedValue(ada);
  host.server.mockResolvedValue({ connections: [], shown: null });

  const { result } = renderHook(() => useCommentThreads(TASK_ID, "plan.md"), {
    wrapper,
  });

  await vi.waitFor(() => {
    expect(result.current).toEqual([{ ...mine, comments: [mine.comments[0]] }]);
  });
});
