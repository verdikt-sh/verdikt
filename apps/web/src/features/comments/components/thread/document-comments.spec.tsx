import type { CommentAuthor, CommentThread } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  type CommentSurface,
  CommentSurfaceProvider,
} from "~/components/app-shell/comment-surface";
import { TooltipProvider } from "~/components/ui/tooltip";
import { DocumentComments } from "~/features/comments/components/thread/document-comments";
import {
  useCommentDraft,
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import type { AnchorCapture, AnchoredThread } from "~/lib/comment-anchor";
import {
  commentAuthorQuery,
  commentThreadsQuery,
  unreadCommentsQuery,
} from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  reply: vi.fn<(input: unknown) => Promise<unknown>>(),
  createThread: vi.fn<(input: unknown) => Promise<unknown>>(),
  resolve: vi.fn<(input: unknown) => Promise<unknown>>(),
  reopen: vi.fn<(input: unknown) => Promise<unknown>>(),
  delete: vi.fn<(input: unknown) => Promise<unknown>>(),
  markRead: vi.fn<(input: unknown) => Promise<unknown>>(),
  markUnread: vi.fn<(input: unknown) => Promise<unknown>>(),
  pending: vi.fn<() => Promise<never>>(),
}));

const notices = vi.hoisted(() => ({
  refused: vi.fn<(error: unknown, retry?: () => void) => void>(),
  notify: vi.fn<(code: string) => void>(),
  dismissible: vi.fn<(code: string) => () => void>(),
  undoable:
    vi.fn<
      (
        code: string,
        notice: { detail: string; onUndo: () => void },
      ) => () => void
    >(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    comment: {
      reply: (input: unknown) => host.reply(input),
      createThread: (input: unknown) => host.createThread(input),
      resolve: (input: unknown) => host.resolve(input),
      reopen: (input: unknown) => host.reopen(input),
      delete: (input: unknown) => host.delete(input),
      listThreads: () => host.pending(),
      author: () => host.pending(),
      countOpen: () => host.pending(),
      listUnread: () => host.pending(),
      markRead: (input: unknown) => host.markRead(input),
      markUnread: (input: unknown) => host.markUnread(input),
    },
    server: { get: () => host.pending() },
    preference: { get: () => host.pending() },
    sync: {
      status: () => host.pending(),
      listUnsent: () => host.pending(),
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notifySaveRefused: notices.refused,
    notify: notices.notify,
    notifyUndoable: notices.undoable,
    notifyDismissible: notices.dismissible,
    notifyFailure: failureNoticeOn(notices.notify),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const KEY = `${TASK_ID}\nplan.md`;
const ADA: CommentAuthor = {
  id: "0190a4c0-0000-7000-8000-0000000000a1",
  name: "Ada",
};

const CAPTURE: AnchorCapture = {
  anchor: { unit: "block", exact: "the window", prefix: "", suffix: "" },
  placement: { block: 2, unit: 0, start: 0, end: 10 },
};

let queryClient: QueryClient;
let under: HTMLElement;
let end: HTMLElement;

function threadOf(id: string, body: string): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: body, prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt: null,
    comments: [
      {
        writtenWith: null,
        id: `${id.slice(0, -2)}c1`,
        author: ADA,
        body,
        createdAt: "2026-11-20T10:00:00.000Z",
        editedAt: null,
        deleted: false,
      },
    ],
  };
}

function placedAt(block: number): AnchoredThread {
  return {
    placement: { block, unit: 0, start: 0, end: 3 },
    source: { line: block, columns: null },
  };
}

const NEAR = threadOf("0190a4c0-0000-7000-8000-000000000071", "near");
const ALSO = threadOf("0190a4c0-0000-7000-8000-000000000072", "also");
const FAR = threadOf("0190a4c0-0000-7000-8000-000000000073", "far");
const PLACED = new Map([
  [NEAR.id, placedAt(1)],
  [ALSO.id, placedAt(1)],
  [FAR.id, placedAt(4)],
]);

function surfaceOf(change: Partial<CommentSurface> = {}): ReactNode {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <CommentSurfaceProvider
          value={{
            taskId: TASK_ID,
            owner: "me",
            path: "plan.md",
            key: KEY,
            view: "rendered",
            placed: PLACED,
            under,
            end: null,
            menu: null,
            closeMenu: () => undefined,
            ...change,
          }}
        >
          <DocumentComments />
        </CommentSurfaceProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function wrapperIn(element: HTMLElement): Element | null {
  return element.querySelector(":scope > div");
}

function composeDraft(): void {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.compose(KEY, CAPTURE);
  });
}

function selectThread(threadId: string | null): void {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.select(KEY, threadId);
  });
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [NEAR, ALSO, FAR],
  });
  queryClient.setQueryData(commentAuthorQuery().queryKey, ADA);
  host.reply.mockReset();
  host.createThread.mockReset();
  notices.notify.mockReset();
  host.pending.mockReturnValue(new Promise(() => undefined));
  notices.refused.mockReset();
  notices.undoable.mockReset();
  notices.undoable.mockReturnValue(() => undefined);
  notices.dismissible.mockReset();
  notices.dismissible.mockReturnValue(() => undefined);
  for (const call of [
    host.resolve,
    host.reopen,
    host.delete,
    host.markRead,
    host.markUnread,
  ]) {
    call.mockReset();
    call.mockReturnValue(new Promise(() => undefined));
  }
  under = document.createElement("div");
  end = document.createElement("div");
  document.body.append(under, end);
});

afterEach(() => {
  selectThread(null);
  under.remove();
  end.remove();
});

it("shows nothing while no thread is selected", () => {
  render(surfaceOf());

  expect(screen.queryByRole("article")).not.toBeInTheDocument();
});

it("shows the threads of the selected unit under it, the selected one expanded", () => {
  selectThread(ALSO.id);
  render(surfaceOf());

  const cards = within(under).getAllByRole("article");
  expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
    'Comment thread on "near"',
    'Comment thread on "also"',
  ]);
  expect(cards[1]).toHaveAttribute("aria-current", "true");
  expect(cards[0]).not.toHaveAttribute("aria-current");
  expect(wrapperIn(under)).toHaveClass("max-w-md");
});

it("shows nothing until the reader published a host and the placements", () => {
  selectThread(NEAR.id);
  const view = render(surfaceOf({ under: null }));
  expect(screen.queryByRole("article")).not.toBeInTheDocument();

  view.rerender(surfaceOf({ placed: null }));
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
});

it("expands another thread of the unit when it is clicked", () => {
  selectThread(NEAR.id);
  render(surfaceOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(
    within(under).getByRole("button", { name: "Open the thread by Ada" }),
  );

  expect(selected.current).toBe(ALSO.id);
});

it("offers no reply field until the author is known", async () => {
  queryClient.removeQueries({ queryKey: commentAuthorQuery().queryKey });
  selectThread(NEAR.id);
  render(surfaceOf());

  expect(within(under).getAllByRole("article")).toHaveLength(2);
  expect(
    within(under).queryByRole("textbox", { name: "Reply" }),
  ).not.toBeInTheDocument();

  act(() => {
    queryClient.setQueryData(commentAuthorQuery().queryKey, ADA);
  });
  expect(
    await within(under).findByRole("textbox", { name: "Reply" }),
  ).toBeInTheDocument();
});

it("offers to send a refused reply again", async () => {
  host.reply.mockRejectedValue(new Error("refused"));
  selectThread(NEAR.id);
  render(surfaceOf());
  const field = within(under).getByRole("textbox", { name: "Reply" });

  fireEvent.change(field, { target: { value: "Agreed" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  await waitFor(() => {
    expect(notices.refused).toHaveBeenCalledOnce();
  });
  expect(host.reply).toHaveBeenCalledWith(
    expect.objectContaining({ threadId: NEAR.id, body: "Agreed" }),
  );

  host.reply.mockReturnValue(new Promise(() => undefined));
  act(() => {
    notices.refused.mock.lastCall?.[1]?.();
  });
  await waitFor(() => {
    expect(host.reply).toHaveBeenCalledTimes(2);
  });
});

it("shows the composer alone under the drafted unit, once the author is known", async () => {
  queryClient.removeQueries({ queryKey: commentAuthorQuery().queryKey });
  composeDraft();
  render(surfaceOf());

  expect(within(under).queryByRole("group")).not.toBeInTheDocument();
  act(() => {
    queryClient.setQueryData(commentAuthorQuery().queryKey, ADA);
  });

  const composer = await within(under).findByRole("group", {
    name: "New comment",
  });
  expect(within(composer).getByText("the window")).toBeInTheDocument();
  expect(within(under).queryByRole("article")).not.toBeInTheDocument();
  expect(wrapperIn(under)).toHaveClass("max-w-md");
});

it("creates the thread at once and selects it in place of the draft", async () => {
  host.createThread.mockReturnValue(new Promise(() => undefined));
  composeDraft();
  render(surfaceOf());
  const { result } = renderHook(() => ({
    selected: useSelectedThread(KEY),
    draft: useCommentDraft(KEY),
  }));
  const field = within(under).getByRole("textbox", { name: "Comment" });

  fireEvent.change(field, { target: { value: "Too short?" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  expect(result.current.draft).toBeNull();
  await waitFor(() => {
    expect(
      queryClient
        .getQueryData<{ threads: CommentThread[] }>(
          commentThreadsQuery(TASK_ID, "plan.md").queryKey,
        )
        ?.threads.at(-1),
    ).toMatchObject({
      id: result.current.selected,
      comments: [{ body: "Too short?" }],
    });
  });
  await waitFor(() => {
    expect(host.createThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: result.current.selected,
        anchor: CAPTURE.anchor,
      }),
    );
  });
  expect(
    within(under).queryByRole("group", { name: "New comment" }),
  ).not.toBeInTheDocument();
});

it("reopens the composer with its text when the host refuses the thread", async () => {
  host.createThread.mockRejectedValue(new Error("refused"));
  composeDraft();
  render(surfaceOf());
  const field = within(under).getByRole("textbox", { name: "Comment" });

  fireEvent.change(field, { target: { value: "Too short?" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  await waitFor(() => {
    expect(notices.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(
    await within(under).findByRole("textbox", { name: "Comment" }),
  ).toHaveValue("Too short?");
});

it("reopens the refused composer with its text even when the comments closed before the refusal", async () => {
  const refusal = Promise.withResolvers<never>();
  host.createThread.mockReturnValue(refusal.promise);
  composeDraft();
  const { unmount } = render(surfaceOf());
  const field = within(under).getByRole("textbox", { name: "Comment" });
  fireEvent.change(field, { target: { value: "Too short?" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
  await waitFor(() => {
    expect(host.createThread).toHaveBeenCalledOnce();
  });

  unmount();
  refusal.reject(new Error("refused"));
  await waitFor(() => {
    expect(notices.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  render(surfaceOf());

  expect(
    await within(under).findByRole("textbox", { name: "Comment" }),
  ).toHaveValue("Too short?");
});

it("only says a thread was refused when another thread was opened since", async () => {
  const refusal = Promise.withResolvers<never>();
  host.createThread.mockReturnValue(refusal.promise);
  composeDraft();
  render(surfaceOf());
  const field = within(under).getByRole("textbox", { name: "Comment" });
  fireEvent.change(field, { target: { value: "Too short?" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
  await waitFor(() => {
    expect(host.createThread).toHaveBeenCalledOnce();
  });
  selectThread(FAR.id);

  refusal.reject(new Error("refused"));
  await waitFor(() => {
    expect(notices.notify).toHaveBeenCalledWith("UNEXPECTED");
  });

  expect(
    within(under).queryByRole("group", { name: "New comment" }),
  ).not.toBeInTheDocument();
  expect(within(under).getByRole("article")).toBeInTheDocument();
});

it("drops the draft on Close", () => {
  composeDraft();
  render(surfaceOf());
  const { result } = renderHook(() => useCommentDraft(KEY));

  fireEvent.click(within(under).getByRole("button", { name: "Close" }));

  expect(result.current).toBeNull();
  expect(within(under).queryByRole("group")).not.toBeInTheDocument();
});

function undoOf(call: number): () => void {
  return notices.undoable.mock.calls[call]?.[1].onUndo ?? (() => undefined);
}

it("resolves a thread, opens the one before it in the unit and offers to undo it", async () => {
  host.resolve.mockResolvedValue({});
  selectThread(ALSO.id);
  render(surfaceOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(within(under).getByRole("button", { name: "Resolve" }));

  expect(selected.current).toBe(NEAR.id);
  expect(notices.undoable).toHaveBeenCalledWith("COMMENT.RESOLVED", {
    detail: "also",
    onUndo: expect.any(Function),
  });
  await waitFor(() => {
    expect(host.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: ALSO.id }),
    );
  });

  undoOf(0)();

  await waitFor(() => {
    expect(host.reopen).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: ALSO.id }),
    );
  });
});

it("after a resolve, opens the next thread of the unit first", () => {
  selectThread(NEAR.id);
  render(surfaceOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(within(under).getByRole("button", { name: "Resolve" }));

  expect(selected.current).toBe(ALSO.id);
});

it("closes the comments when the resolved thread was alone on its unit", () => {
  selectThread(FAR.id);
  render(surfaceOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(within(under).getByRole("button", { name: "Resolve" }));

  expect(selected.current).toBeNull();
});

it("keeps an Undo for each resolved thread", async () => {
  host.resolve.mockResolvedValue({});
  host.reopen.mockResolvedValue({});
  selectThread(NEAR.id);
  const view = render(surfaceOf());
  fireEvent.click(within(under).getByRole("button", { name: "Resolve" }));
  selectThread(FAR.id);
  view.rerender(surfaceOf());
  fireEvent.click(within(under).getByRole("button", { name: "Resolve" }));

  undoOf(1)();
  undoOf(0)();

  await waitFor(() => {
    expect(host.reopen).toHaveBeenCalledTimes(2);
  });
  expect(host.reopen.mock.calls.map(([input]) => input)).toEqual([
    expect.objectContaining({ threadId: FAR.id }),
    expect.objectContaining({ threadId: NEAR.id }),
  ]);
});

it("takes the Undo back and says why when the host refuses to resolve", async () => {
  const drop = vi.fn();
  notices.undoable.mockReturnValue(drop);
  host.resolve.mockRejectedValue(new Error("refused"));
  selectThread(NEAR.id);
  render(surfaceOf());

  fireEvent.click(within(under).getByRole("button", { name: "Resolve" }));

  await waitFor(() => {
    expect(notices.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(drop).toHaveBeenCalledOnce();
});

async function confirmDelete(): Promise<void> {
  fireEvent.keyDown(
    within(under).getByRole("button", { name: "Comment actions" }),
    { key: "Enter" },
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Delete this comment?",
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));
}

it("deletes my comment once confirmed and says so", async () => {
  selectThread(NEAR.id);
  render(surfaceOf());

  await confirmDelete();

  expect(notices.dismissible).toHaveBeenCalledWith("COMMENT.DELETED");
  await waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: NEAR.id,
        commentId: NEAR.comments[0]?.id,
      }),
    );
  });
});

it("takes the deleted notice back and says why when the host refuses to delete", async () => {
  const drop = vi.fn();
  notices.dismissible.mockReturnValue(drop);
  host.delete.mockRejectedValue(new Error("refused"));
  selectThread(NEAR.id);
  render(surfaceOf());

  await confirmDelete();

  await waitFor(() => {
    expect(notices.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(drop).toHaveBeenCalledOnce();
  expect(notices.notify).not.toHaveBeenCalledWith("COMMENT.DELETED");
});

it("deletes nothing and says nothing when the deletion is cancelled", async () => {
  selectThread(NEAR.id);
  render(surfaceOf());

  fireEvent.keyDown(
    within(under).getByRole("button", { name: "Comment actions" }),
    { key: "Enter" },
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Delete this comment?",
  });
  fireEvent.keyDown(dialog, { key: "Escape" });

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.delete).not.toHaveBeenCalled();
  expect(notices.dismissible).not.toHaveBeenCalled();
  expect(within(under).getByText("near")).toBeInTheDocument();
});

it("lists the outdated threads at the end of the document, even while drafting", () => {
  const placed = new Map([...PLACED, [FAR.id, null]]);
  composeDraft();
  render(surfaceOf({ placed, end }));

  const section = within(end).getByRole("region", {
    name: "Outdated comments",
  });
  expect(
    within(section)
      .getAllByRole("article")
      .map((card) => card.getAttribute("aria-label")),
  ).toEqual(['Comment thread on "far"']);
  expect(within(section).getByText("The quoted text changed")).toBeVisible();
});

const GRACE: CommentAuthor = {
  id: "0190a4c0-0000-7000-8000-0000000000a2",
  name: "Grace",
};

const ANSWER = "0190a4c0-0000-7000-8000-0000000000d1";

function answeredByGrace(): void {
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [
      {
        ...NEAR,
        comments: [
          ...NEAR.comments,
          {
            writtenWith: null,
            id: ANSWER,
            author: GRACE,
            body: "Agreed",
            createdAt: "2026-11-20T11:00:00.000Z",
            editedAt: null,
            deleted: false,
          },
        ],
      },
      ALSO,
      FAR,
    ],
  });
  queryClient.setQueryData(unreadCommentsQuery().queryKey, {
    threads: [
      {
        threadId: NEAR.id,
        taskId: TASK_ID,
        path: "plan.md",
        unread: 1,
        firstUnreadId: ANSWER,
      },
    ],
  });
}

it("marks the thread it opens read up to its last comment, and keeps the New line above what was unread", async () => {
  answeredByGrace();
  selectThread(NEAR.id);
  render(surfaceOf());

  await waitFor(() => {
    expect(host.markRead).toHaveBeenCalledExactlyOnceWith({
      threadId: NEAR.id,
      upTo: ANSWER,
    });
  });
  const line = within(under).getByRole("separator", {
    name: "Unread comments",
  });
  expect(
    within(under).getByText("Agreed").compareDocumentPosition(line) &
      Node.DOCUMENT_POSITION_PRECEDING,
  ).not.toBe(0);
  expect(queryClient.getQueryData(unreadCommentsQuery().queryKey)).toEqual({
    threads: [],
  });
});

it("marks a comment unread from the open thread, draws the New line above it and leaves it unread", async () => {
  answeredByGrace();
  queryClient.setQueryData(unreadCommentsQuery().queryKey, { threads: [] });
  selectThread(NEAR.id);
  render(surfaceOf());
  await waitFor(() => {
    expect(host.markRead).toHaveBeenCalledOnce();
  });
  expect(
    within(under).queryByRole("separator", { name: "Unread comments" }),
  ).not.toBeInTheDocument();

  fireEvent.contextMenu(within(under).getByText("Agreed"));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Mark as unread" }),
  );

  await waitFor(() => {
    expect(host.markUnread).toHaveBeenCalledExactlyOnceWith({
      threadId: NEAR.id,
      commentId: ANSWER,
    });
  });
  expect(
    await within(under).findByRole("separator", { name: "Unread comments" }),
  ).toBeInTheDocument();
  expect(host.markRead).toHaveBeenCalledOnce();
});
