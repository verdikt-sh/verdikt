import type { CommentThread, CommentThreadList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useCommentWrites } from "~/api/comment.mutations";
import { useCommentThreads, useResolvedThreads } from "~/api/comment.queries";
import { commentThreadsQuery } from "~/lib/host-queries";

type ReplyInput = { threadId: string; id: string; body: string };

type ThreadInput = { threadId: string };

type EditInput = { threadId: string; commentId: string; body: string };

type CreateInput = {
  id: string;
  taskId: string;
  path: string;
  anchor: CommentThread["anchor"];
  comment: { id: string; body: string };
};

const host = vi.hoisted(() => ({
  createThread: vi.fn<(input: CreateInput) => Promise<CommentThread>>(),
  reply: vi.fn<(input: ReplyInput) => Promise<CommentThread>>(),
  listThreads: vi.fn<() => Promise<CommentThreadList>>(),
  countOpen: vi.fn<() => Promise<unknown>>(),
  edit: vi.fn<(input: EditInput) => Promise<CommentThread>>(),
  delete: vi.fn<(input: EditInput) => Promise<unknown>>(),
  resolve: vi.fn<(input: ThreadInput) => Promise<CommentThread>>(),
  reopen: vi.fn<(input: ThreadInput) => Promise<CommentThread>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    comment: {
      createThread: (input: CreateInput) => host.createThread(input),
      reply: (input: ReplyInput) => host.reply(input),
      listThreads: () => host.listThreads(),
      countOpen: () => host.countOpen(),
      edit: (input: EditInput) => host.edit(input),
      delete: (input: EditInput) => host.delete(input),
      resolve: (input: ThreadInput) => host.resolve(input),
      reopen: (input: ThreadInput) => host.reopen(input),
      author: () => new Promise(() => undefined),
    },
    server: { get: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const THREAD_ID = "0190a4c0-0000-7000-8000-000000000071";
const ADA = { id: "0190a4c0-0000-7000-8000-0000000000a1", name: "Ada" };
const THREADS_KEY = commentThreadsQuery(TASK_ID, "plan.md").queryKey;

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function thread(): CommentThread {
  return {
    id: THREAD_ID,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt: null,
    comments: [
      {
        id: "0190a4c0-0000-7000-8000-0000000000c1",
        author: ADA,
        body: "Is this right?",
        createdAt: "2026-11-20T10:00:00.000Z",
        editedAt: null,
        deleted: false,
      },
    ],
  };
}

function shown(): CommentThread | undefined {
  return queryClient.getQueryData<CommentThreadList>(THREADS_KEY)?.threads[0];
}

function bodies(): readonly string[] {
  const list = queryClient.getQueryData<CommentThreadList>(THREADS_KEY);
  return list?.threads[0]?.comments.map(({ body }) => body) ?? [];
}

function pending<T>() {
  let settle: { resolve: (value: T) => void; reject: (error: Error) => void } =
    { resolve: () => undefined, reject: () => undefined };
  const promise = new Promise<T>((resolve, reject) => {
    settle = { resolve, reject };
  });
  return { promise, settle };
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(THREADS_KEY, { threads: [thread()] });
  host.reply.mockReset();
  host.createThread.mockReset();
  host.edit.mockReset();
  host.delete.mockReset();
  host.resolve.mockReset();
  host.reopen.mockReset();
  host.listThreads.mockReset();
  host.listThreads.mockReturnValue(new Promise(() => undefined));
  host.countOpen.mockReturnValue(new Promise(() => undefined));
});

it("shows the reply before the host answers", async () => {
  host.reply.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.reply(
      { threadId: THREAD_ID, body: "Yes", author: ADA },
      { onError: () => undefined },
    );
  });

  await vi.waitFor(() => {
    expect(bodies()).toEqual(["Is this right?", "Yes"]);
  });
  expect(host.reply).toHaveBeenCalledWith(
    expect.objectContaining({ threadId: THREAD_ID, body: "Yes" }),
  );
});

it("takes the reply back and says so when the host refuses", async () => {
  host.reply.mockRejectedValue(new Error("refused"));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.reply(
      { threadId: THREAD_ID, body: "Yes", author: ADA },
      { onError: refused },
    );
  });

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(bodies()).toEqual(["Is this right?"]);
});

it("sends two replies one after the other, in order", async () => {
  const first = pending<CommentThread>();
  host.reply
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.reply(
      { threadId: THREAD_ID, body: "One", author: ADA },
      { onError: () => undefined },
    );
    result.current.reply(
      { threadId: THREAD_ID, body: "Two", author: ADA },
      { onError: () => undefined },
    );
  });

  await vi.waitFor(() => {
    expect(bodies()).toEqual(["Is this right?", "One", "Two"]);
  });
  expect(host.reply).toHaveBeenCalledOnce();

  first.settle.resolve(thread());

  await vi.waitFor(() => {
    expect(host.reply).toHaveBeenCalledTimes(2);
  });
  expect(host.reply.mock.calls.map(([input]) => input.body)).toEqual([
    "One",
    "Two",
  ]);
});

const ANCHOR = {
  unit: "block",
  exact: "a quote",
  prefix: null,
  suffix: null,
} as const;

function threadIds(): readonly string[] {
  const list = queryClient.getQueryData<CommentThreadList>(THREADS_KEY);
  return list?.threads.map(({ id }) => id) ?? [];
}

it("shows a new thread before the host answers, under the id it sends", async () => {
  host.createThread.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  let id = "";
  act(() => {
    id = result.current.create(
      { anchor: ANCHOR, body: "New thread", author: ADA },
      { onError: () => undefined },
    );
  });

  await vi.waitFor(() => {
    expect(threadIds()).toEqual([THREAD_ID, id]);
  });
  const created = queryClient
    .getQueryData<CommentThreadList>(THREADS_KEY)
    ?.threads.at(-1);
  expect(created?.comments.map(({ body, author }) => [body, author])).toEqual([
    ["New thread", ADA],
  ]);
  expect(host.createThread).toHaveBeenCalledWith({
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: ANCHOR,
    comment: { id: created?.comments[0]?.id, body: "New thread" },
  });
});

it("takes a new thread back and says so when the host refuses", async () => {
  host.createThread.mockRejectedValue(new Error("refused"));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.create(
      { anchor: ANCHOR, body: "New thread", author: ADA },
      { onError: refused },
    );
  });

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(threadIds()).toEqual([THREAD_ID]);
});

it("sends a reply to a new thread only once the thread is created", async () => {
  const created = pending<CommentThread>();
  host.createThread.mockReturnValue(created.promise);
  host.reply.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    const threadId = result.current.create(
      { anchor: ANCHOR, body: "New thread", author: ADA },
      { onError: () => undefined },
    );
    result.current.reply(
      { threadId, body: "Follow-up", author: ADA },
      { onError: () => undefined },
    );
  });

  await vi.waitFor(() => {
    expect(host.createThread).toHaveBeenCalledOnce();
  });
  expect(host.reply).not.toHaveBeenCalled();

  created.settle.resolve(thread());

  await vi.waitFor(() => {
    expect(host.reply).toHaveBeenCalledOnce();
  });
});

function approved(): CommentThread | undefined {
  return queryClient
    .getQueryData<CommentThreadList>(THREADS_KEY)
    ?.threads.find(({ id }) => id !== THREAD_ID);
}

it("approves a passage as a thread already resolved, resolving it only once created", async () => {
  const created = pending<CommentThread>();
  host.createThread.mockReturnValue(created.promise);
  host.resolve.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(
    () => ({
      writes: useCommentWrites(TASK_ID, "plan.md"),
      open: useCommentThreads(TASK_ID, "plan.md"),
      resolved: useResolvedThreads(TASK_ID, "plan.md"),
    }),
    { wrapper },
  );

  act(() => {
    result.current.writes.createResolved(
      { anchor: ANCHOR, body: "Looks good", author: ADA },
      { onError: () => undefined },
    );
  });

  await vi.waitFor(() => {
    expect(host.createThread).toHaveBeenCalledOnce();
  });
  expect(approved()?.resolvedAt).not.toBeNull();
  expect(approved()?.comments.map(({ body }) => body)).toEqual(["Looks good"]);
  expect(result.current.resolved.map(({ id }) => id)).toEqual([approved()?.id]);
  expect(result.current.open.map(({ id }) => id)).toEqual([THREAD_ID]);
  expect(host.resolve).not.toHaveBeenCalled();

  created.settle.resolve(thread());

  await vi.waitFor(() => {
    expect(host.resolve).toHaveBeenCalledWith({ threadId: approved()?.id });
  });
  expect(host.createThread.mock.calls[0]?.[0].id).toBe(approved()?.id);
});

it("never resolves a refused approval, takes it back and says so once", async () => {
  host.createThread.mockRejectedValue(new Error("refused"));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.createResolved(
      { anchor: ANCHOR, body: "Looks good", author: ADA },
      { onError: refused },
    );
  });

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(threadIds()).toEqual([THREAD_ID]);
  expect(host.resolve).not.toHaveBeenCalled();
});

it("takes an approval back and says so once when its resolve is refused", async () => {
  host.createThread.mockResolvedValue(thread());
  host.resolve.mockRejectedValue(new Error("refused"));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.createResolved(
      { anchor: ANCHOR, body: "Looks good", author: ADA },
      { onError: refused },
    );
  });

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(host.resolve).toHaveBeenCalledOnce();
  expect(threadIds()).toEqual([THREAD_ID]);
});

it("sends a write queued after an approval once both its calls are done", async () => {
  const created = pending<CommentThread>();
  const resolved = pending<CommentThread>();
  host.createThread.mockReturnValue(created.promise);
  host.resolve.mockReturnValueOnce(resolved.promise);
  host.reply.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.createResolved(
      { anchor: ANCHOR, body: "Looks good", author: ADA },
      { onError: () => undefined },
    );
    result.current.reply(
      { threadId: THREAD_ID, body: "Follow-up", author: ADA },
      { onError: () => undefined },
    );
  });

  created.settle.resolve(thread());
  await vi.waitFor(() => {
    expect(host.resolve).toHaveBeenCalledOnce();
  });
  expect(host.reply).not.toHaveBeenCalled();

  resolved.settle.resolve(thread());

  await vi.waitFor(() => {
    expect(host.reply).toHaveBeenCalledOnce();
  });
});

const COMMENT_ID = "0190a4c0-0000-7000-8000-0000000000c1";

it("edits, resolves and deletes before the host answers", async () => {
  host.edit.mockReturnValue(new Promise(() => undefined));
  host.resolve.mockReturnValue(new Promise(() => undefined));
  host.delete.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });
  const refused = { onError: () => undefined };

  act(() => {
    result.current.edit(
      { threadId: THREAD_ID, commentId: COMMENT_ID, body: "Is it?" },
      refused,
    );
  });
  await vi.waitFor(() => {
    expect(bodies()).toEqual(["Is it?"]);
  });
  expect(shown()?.comments[0]?.editedAt).not.toBeNull();

  act(() => {
    result.current.resolve({ threadId: THREAD_ID }, refused);
  });
  await vi.waitFor(() => {
    expect(shown()?.resolvedAt).not.toBeNull();
  });

  act(() => {
    result.current.remove(
      { threadId: THREAD_ID, commentId: COMMENT_ID },
      refused,
    );
  });
  await vi.waitFor(() => {
    expect(shown()).toBeUndefined();
  });
});

it("puts a resolved thread back and says so when the host refuses, even once unmounted", async () => {
  const answer = pending<CommentThread>();
  host.resolve.mockReturnValue(answer.promise);
  const refused = vi.fn();
  const { result, unmount } = renderHook(
    () => useCommentWrites(TASK_ID, "plan.md"),
    { wrapper },
  );

  act(() => {
    result.current.resolve({ threadId: THREAD_ID }, { onError: refused });
  });
  await vi.waitFor(() => {
    expect(shown()?.resolvedAt).not.toBeNull();
  });
  unmount();
  answer.settle.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(shown()?.resolvedAt).toBeNull();
});

it("puts a deleted comment back and says so when the host refuses", async () => {
  host.delete.mockRejectedValue(new Error("refused"));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.remove(
      { threadId: THREAD_ID, commentId: COMMENT_ID },
      { onError: refused },
    );
  });

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(shown()).toEqual(thread());
});

it("reopens a resolved thread", async () => {
  queryClient.setQueryData(THREADS_KEY, {
    threads: [{ ...thread(), resolvedAt: "2026-11-20T11:00:00.000Z" }],
  });
  host.reopen.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.reopen(
      { threadId: THREAD_ID },
      { onError: () => undefined },
    );
  });

  await vi.waitFor(() => {
    expect(shown()?.resolvedAt).toBeNull();
  });
  expect(host.reopen).toHaveBeenCalledWith(
    expect.objectContaining({ threadId: THREAD_ID }),
  );
});

it("keeps a queued resolve when an edit before it is refused", async () => {
  const edited = pending<CommentThread>();
  host.edit.mockReturnValue(edited.promise);
  host.resolve.mockReturnValue(new Promise(() => undefined));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.edit(
      { threadId: THREAD_ID, commentId: COMMENT_ID, body: "Is it?" },
      { onError: refused },
    );
    result.current.resolve(
      { threadId: THREAD_ID },
      { onError: () => undefined },
    );
  });
  await vi.waitFor(() => {
    expect(shown()?.resolvedAt).not.toBeNull();
  });
  edited.settle.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(bodies()).toEqual(["Is this right?"]);
  expect(shown()?.comments[0]?.editedAt).toBeNull();
  expect(shown()?.resolvedAt).not.toBeNull();
});

it("keeps a queued edit when a resolve before it is refused", async () => {
  const resolved = pending<CommentThread>();
  host.resolve.mockReturnValue(resolved.promise);
  host.edit.mockReturnValue(new Promise(() => undefined));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.resolve({ threadId: THREAD_ID }, { onError: refused });
    result.current.edit(
      { threadId: THREAD_ID, commentId: COMMENT_ID, body: "Is it?" },
      { onError: () => undefined },
    );
  });
  await vi.waitFor(() => {
    expect(bodies()).toEqual(["Is it?"]);
  });
  resolved.settle.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(shown()?.resolvedAt).toBeNull();
  expect(bodies()).toEqual(["Is it?"]);
});

it("keeps a queued edit of another comment when a delete before it is refused", async () => {
  const [first] = thread().comments;
  if (first === undefined) throw new Error("no comment");
  const reply = {
    ...first,
    id: "0190a4c0-0000-7000-8000-0000000000c2",
    body: "Yes",
  };
  queryClient.setQueryData(THREADS_KEY, {
    threads: [{ ...thread(), comments: [...thread().comments, reply] }],
  });
  const deleted = pending<unknown>();
  host.delete.mockReturnValue(deleted.promise);
  host.edit.mockReturnValue(new Promise(() => undefined));
  const refused = vi.fn();
  const { result } = renderHook(() => useCommentWrites(TASK_ID, "plan.md"), {
    wrapper,
  });

  act(() => {
    result.current.remove(
      { threadId: THREAD_ID, commentId: COMMENT_ID },
      { onError: refused },
    );
    result.current.edit(
      { threadId: THREAD_ID, commentId: reply.id, body: "Sure" },
      { onError: () => undefined },
    );
  });
  await vi.waitFor(() => {
    expect(bodies()).toEqual(["Is this right?", "Sure"]);
  });
  deleted.settle.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(refused).toHaveBeenCalledOnce();
  });
  expect(shown()?.comments.map((comment) => comment.deleted)).toEqual([
    false,
    false,
  ]);
  expect(bodies()).toEqual(["Is this right?", "Sure"]);
});
