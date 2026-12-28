import type { CommentThread } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CommentSurfaceProvider } from "~/components/app-shell/comment-surface";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CopyForAgentAction } from "~/features/comments/components/thread/copy-for-agent-action";
import { DocumentComments } from "~/features/comments/components/thread/document-comments";
import { commentsForAgent } from "~/features/comments/lib/comments-for-agent";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import type { AnchoredThread } from "~/lib/comment-anchor";
import { commentAuthorQuery, commentThreadsQuery } from "~/lib/host-queries";

const writeText = vi.fn<(text: string) => Promise<void>>();

const never = vi.hoisted(() => ({
  pending: () => new Promise<never>(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { pending } = never;
  const client = {
    comment: {
      listThreads: pending,
      author: pending,
      countOpen: pending,
      listUnread: pending,
    },
    server: { get: pending },
    preference: { get: pending },
    sync: { status: pending, listUnsent: pending },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const KEY = `${TASK_ID}\nplan.md`;
const ADA = { id: "0190a4c0-0000-7000-8000-0000000000a1", name: "Ada" };

const PLACEMENT: AnchoredThread = {
  placement: { block: 1, unit: 0, start: 0, end: 3 },
  source: { line: 1, columns: null },
};

let queryClient: QueryClient;
let under: HTMLElement;
let end: HTMLElement;

function threadOf(id: string, quote: string): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: quote, prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt: null,
    comments: [
      {
        writtenWith: null,
        id: `${id}-c1`,
        author: ADA,
        body: `On ${quote}`,
        createdAt: "2026-11-20T10:00:00.000Z",
        editedAt: null,
        deleted: false,
      },
    ],
  };
}

const NEAR = threadOf("0190a4c0-0000-7000-8000-000000000071", "near");
const ALSO = threadOf("0190a4c0-0000-7000-8000-000000000072", "also");
const GONE = threadOf("0190a4c0-0000-7000-8000-000000000073", "gone");

function select(threadId: string | null): void {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.select(KEY, threadId);
  });
}

function renderComments(): void {
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <CommentSurfaceProvider
          value={{
            taskId: TASK_ID,
            owner: "me",
            path: "plan.md",
            key: KEY,
            view: "rendered",
            placed: new Map([
              [NEAR.id, PLACEMENT],
              [ALSO.id, PLACEMENT],
              [GONE.id, null],
            ]),
            under,
            end,
            menu: null,
            closeMenu: () => undefined,
          }}
        >
          <DocumentComments />
        </CommentSurfaceProvider>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [NEAR, ALSO, GONE],
  });
  queryClient.setQueryData(commentAuthorQuery().queryKey, ADA);
  under = document.createElement("div");
  end = document.createElement("div");
  document.body.append(under, end);
  writeText.mockReset();
  writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  select(null);
  under.remove();
  end.remove();
});

it("copies when pressed", () => {
  const onCopy = vi.fn<() => void>();
  render(
    <TooltipProvider>
      <CopyForAgentAction onCopy={onCopy} />
    </TooltipProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Copy for agent" }));

  expect(onCopy).toHaveBeenCalledOnce();
});

it("leaves the focus where it was when pressed, so a focused reply field above does not collapse under the pointer", () => {
  render(
    <TooltipProvider>
      <CopyForAgentAction onCopy={() => undefined} />
    </TooltipProvider>,
  );

  const pressed = fireEvent.mouseDown(
    screen.getByRole("button", { name: "Copy for agent" }),
  );

  expect(pressed).toBe(false);
});

it("offers Copy for agent on the expanded card only, and copies that thread", () => {
  select(ALSO.id);
  renderComments();

  const buttons = within(under).getAllByRole("button", {
    name: "Copy for agent",
  });
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0] ?? under);

  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    commentsForAgent({ path: "plan.md", threads: [ALSO], outdated: new Set() }),
  );
});

it("says an outdated thread is outdated when it is copied", () => {
  select(GONE.id);
  renderComments();

  fireEvent.click(within(end).getByRole("button", { name: "Copy for agent" }));

  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    commentsForAgent({
      path: "plan.md",
      threads: [GONE],
      outdated: new Set([GONE.id]),
    }),
  );
});
