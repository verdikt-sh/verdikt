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
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import type { AnchorCapture, AnchoredThread } from "~/lib/comment-anchor";
import { commentAuthorQuery, commentThreadsQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  reply: vi.fn<(input: unknown) => Promise<unknown>>(),
  createThread: vi.fn<(input: unknown) => Promise<unknown>>(),
  resolve: vi.fn<(input: unknown) => Promise<unknown>>(),
  reopen: vi.fn<(input: unknown) => Promise<unknown>>(),
  delete: vi.fn<(input: unknown) => Promise<unknown>>(),
  pending: vi.fn<() => Promise<never>>(),
}));

const notices = vi.hoisted(() => ({
  refused: vi.fn<(retry?: () => void) => void>(),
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
      markRead: () => host.pending(),
      markUnread: () => host.pending(),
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

function placedAt({
  unit,
  line,
}: {
  unit: number;
  line: number;
}): AnchoredThread {
  return {
    placement: { block: 1, unit, start: 0, end: 3 },
    source: { line, columns: null },
  };
}

const NEAR = threadOf("0190a4c0-0000-7000-8000-000000000071", "near");
const ALSO = threadOf("0190a4c0-0000-7000-8000-000000000072", "also");
const FAR = threadOf("0190a4c0-0000-7000-8000-000000000073", "far");
const PLACED = new Map([
  [NEAR.id, placedAt({ unit: 0, line: 3 })],
  [ALSO.id, placedAt({ unit: 1, line: 3 })],
  [FAR.id, placedAt({ unit: 0, line: 5 })],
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
            view: "source",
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

function wrapperIn(element: HTMLElement): Element | null {
  return element.querySelector(":scope > div");
}

function cardsIn(element: HTMLElement): (string | null)[] {
  return within(element)
    .getAllByRole("article")
    .map((card) => card.getAttribute("aria-label"));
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
  host.reply.mockReturnValue(new Promise(() => undefined));
  host.pending.mockReturnValue(new Promise(() => undefined));
  notices.undoable.mockReset();
  notices.undoable.mockReturnValue(() => undefined);
  host.resolve.mockReset();
  host.resolve.mockReturnValue(new Promise(() => undefined));
  under = document.createElement("div");
  end = document.createElement("div");
  document.body.append(under, end);
});

afterEach(() => {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.cancel(KEY);
  });
  selectThread(null);
  under.remove();
  end.remove();
});

it("shows the threads of the selected thread's line under it, the selected one expanded", () => {
  selectThread(ALSO.id);
  render(surfaceOf());

  expect(cardsIn(under)).toEqual([
    'Comment thread on "near"',
    'Comment thread on "also"',
  ]);
  expect(within(under).getAllByRole("article")[1]).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(wrapperIn(under)).not.toHaveClass("max-w-md");
});

it("shows the threads of the unit instead in the rendered view", () => {
  selectThread(NEAR.id);
  render(surfaceOf({ view: "rendered" }));

  expect(cardsIn(under)).toEqual([
    'Comment thread on "near"',
    'Comment thread on "far"',
  ]);
});

it("draws no composer for a draft in the source", () => {
  composeDraft();
  render(surfaceOf());

  expect(within(under).queryByRole("group")).not.toBeInTheDocument();
});

it("lists the outdated threads at the end of the source", () => {
  const placed = new Map([...PLACED, [FAR.id, null]]);
  render(surfaceOf({ placed, end }));

  const section = within(end).getByRole("region", {
    name: "Outdated comments",
  });
  expect(cardsIn(section)).toEqual(['Comment thread on "far"']);
});

it("replies from the source as in the rendered view", async () => {
  selectThread(NEAR.id);
  render(surfaceOf());
  const field = within(under).getByRole("textbox", { name: "Reply" });

  fireEvent.change(field, { target: { value: "Agreed" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  await waitFor(() => {
    expect(host.reply).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: NEAR.id, body: "Agreed" }),
    );
  });
});

it("resolves from the source, opens the other thread of the line and offers to undo it", async () => {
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
});

async function askToDelete(): Promise<HTMLElement> {
  fireEvent.keyDown(
    within(under).getByRole("button", { name: "Comment actions" }),
    { key: "Enter" },
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  return screen.findByRole("dialog", { name: "Delete this comment?" });
}

it("deletes from the source only once the confirmation says so", async () => {
  host.delete.mockReset();
  host.delete.mockReturnValue(new Promise(() => undefined));
  selectThread(NEAR.id);
  render(surfaceOf());

  fireEvent.click(
    within(await askToDelete()).getByRole("button", { name: "Cancel" }),
  );
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.delete).not.toHaveBeenCalled();

  fireEvent.click(
    within(await askToDelete()).getByRole("button", { name: /^Delete/ }),
  );

  await waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: NEAR.id }),
    );
  });
});
