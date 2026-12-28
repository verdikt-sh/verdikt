import type { CommentAuthor, CommentThread } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { CommentSurfaceProvider } from "~/components/app-shell/comment-surface";
import { TooltipProvider } from "~/components/ui/tooltip";
import { DocumentComments } from "~/features/comments/components/thread/document-comments";
import { commentsForAgent } from "~/features/comments/lib/comments-for-agent";
import {
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import type { AnchoredThread } from "~/lib/comment-anchor";
import {
  commentAuthorQuery,
  commentThreadsQuery,
  serverQuery,
} from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  reopen: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

const never = vi.hoisted(() => ({
  pending: () => new Promise<never>(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { pending } = never;
  const client = {
    comment: {
      reopen: (input: unknown) => host.reopen(input),
      listThreads: pending,
      author: pending,
      countOpen: pending,
      listUnread: pending,
    },
    server: { get: pending },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const KEY = `${TASK_ID}\nplan.md`;
const ADA: CommentAuthor = {
  id: "0190a4c0-0000-7000-8000-0000000000a1",
  name: "Ada",
};
const BOB: CommentAuthor = {
  id: "0190a4c0-0000-7000-8000-0000000000b2",
  name: "Bob",
};

type ThreadOptions = {
  quote: string;
  author?: CommentAuthor;
  resolvedAt?: string | null;
};

let queryClient: QueryClient;
let menu: HTMLElement;
let closeMenu: ReturnType<typeof vi.fn<() => void>>;

function threadOf(
  id: string,
  { quote, author = ADA, resolvedAt = null }: ThreadOptions,
): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: quote, prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt,
    comments: [
      {
        writtenWith: null,
        id: `${id}-c1`,
        author,
        body: `On ${quote}`,
        createdAt: "2026-11-20T10:00:00.000Z",
        editedAt: null,
        deleted: false,
      },
    ],
  };
}

const NEAR = threadOf("0190a4c0-0000-7000-8000-000000000071", {
  quote: "the window",
});
const GONE = threadOf("0190a4c0-0000-7000-8000-000000000072", {
  quote: "a sentence now gone",
});
const FAR = threadOf("0190a4c0-0000-7000-8000-000000000073", {
  quote: "the retry",
});
const DONE = threadOf("0190a4c0-0000-7000-8000-000000000074", {
  quote: "the budget",
  resolvedAt: "2026-11-20T11:00:00.000Z",
});
const HIS = threadOf("0190a4c0-0000-7000-8000-000000000075", {
  quote: "the cache",
  author: BOB,
  resolvedAt: "2026-11-20T11:00:00.000Z",
});

function placedAt(block: number): AnchoredThread {
  return {
    placement: { block, unit: 0, start: 0, end: 3 },
    source: { line: block, columns: null },
  };
}

function openMenu(): void {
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
              [NEAR.id, placedAt(1)],
              [GONE.id, null],
              [FAR.id, placedAt(4)],
            ]),
            under: null,
            end: null,
            menu,
            closeMenu,
          }}
        >
          <DocumentComments />
        </CommentSurfaceProvider>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function selected(): string | null {
  return renderHook(() => useSelectedThread(KEY)).result.current;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(70);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [NEAR, GONE, FAR, DONE, HIS],
  });
  queryClient.setQueryData(commentAuthorQuery().queryKey, ADA);
  host.reopen.mockReset();
  host.reopen.mockReturnValue(new Promise(() => undefined));
  closeMenu = vi.fn<() => void>();
  menu = document.createElement("div");
  document.body.append(menu);
});

afterEach(() => {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.select(KEY, null);
  });
  menu.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("draws the menu in the host the reader published", () => {
  openMenu();
  const shown = within(menu);

  expect(
    within(shown.getByRole("list", { name: "Open comments" })).getAllByRole(
      "button",
    ),
  ).toHaveLength(2);
  expect(
    shown.getByRole("list", { name: "Outdated comments" }),
  ).toHaveTextContent("a sentence now gone");
  expect(
    shown.getByRole("list", { name: "Resolved comments" }),
  ).toHaveTextContent("the budget");
});

it("selects the chosen thread and closes the menu", () => {
  openMenu();
  const shown = within(menu);

  fireEvent.click(shown.getByRole("button", { name: /the retry/ }));

  expect(selected()).toBe(FAR.id);
  expect(closeMenu).toHaveBeenCalledOnce();
});

it("reopens a resolved thread, selects it and closes the menu", async () => {
  host.reopen.mockResolvedValue({});
  openMenu();
  const shown = within(menu);

  fireEvent.click(
    shown.getByRole("button", { name: 'Reopen the thread on "the budget"' }),
  );

  await waitFor(() => {
    expect(closeMenu).toHaveBeenCalledOnce();
  });
  expect(host.reopen).toHaveBeenCalledWith(
    expect.objectContaining({ threadId: DONE.id }),
  );
  expect(selected()).toBe(DONE.id);
});

it("keeps the menu open and selects nothing when the reopen is refused", async () => {
  host.reopen.mockRejectedValue(new Error("refused"));
  openMenu();
  const shown = within(menu);

  fireEvent.click(
    shown.getByRole("button", { name: 'Reopen the thread on "the budget"' }),
  );

  await waitFor(() => {
    expect(
      queryClient.isMutating({
        mutationKey: commentThreadsQuery(TASK_ID, "plan.md").queryKey,
      }),
    ).toBe(0);
  });
  expect(host.reopen).toHaveBeenCalledOnce();
  expect(selected()).toBeNull();
  expect(closeMenu).not.toHaveBeenCalled();
});

it("closes the menu, then copies every open thread, outdated included, in list order", () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  openMenu();
  const shown = within(menu);

  fireEvent.click(shown.getByRole("button", { name: "Copy all for agent" }));

  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    commentsForAgent({
      path: "plan.md",
      threads: [NEAR, GONE, FAR],
      outdated: new Set([GONE.id]),
    }),
  );
  expect(closeMenu).toHaveBeenCalledOnce();
  expect(closeMenu.mock.invocationCallOrder[0]).toBeLessThan(
    writeText.mock.invocationCallOrder[0] ?? 0,
  );
});

it("in solo, lists only the resolved threads I started", () => {
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [],
    shown: null,
  });
  openMenu();
  const shown = within(menu);

  const resolved = shown.getByRole("list", { name: "Resolved comments" });
  expect(resolved).toHaveTextContent("the budget");
  expect(resolved).not.toHaveTextContent("the cache");
});

it("draws nothing while the reader has no menu open", () => {
  menu.remove();
  menu = document.createElement("div");
  render(
    <QueryClientProvider client={queryClient}>
      <CommentSurfaceProvider
        value={{
          taskId: TASK_ID,
          owner: "me",
          path: "plan.md",
          key: KEY,
          view: "rendered",
          placed: null,
          under: null,
          end: null,
          menu: null,
          closeMenu,
        }}
      >
        <DocumentComments />
      </CommentSurfaceProvider>
    </QueryClientProvider>,
  );

  expect(document.body).not.toHaveTextContent("Comments");
});
