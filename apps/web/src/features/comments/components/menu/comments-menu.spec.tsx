import type { CommentThread } from "@repo/sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CommentsMenu } from "~/features/comments/components/menu/comments-menu";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const NOW = new Date("2026-11-20T12:00:00.000Z");

type MenuOptions = {
  open?: readonly CommentThread[];
  outdated?: readonly CommentThread[];
  resolved?: readonly CommentThread[];
  selected?: string | null;
  unread?: ReadonlySet<string>;
  authorId?: string | null;
};

const ADA = "0190a4c0-0000-7000-8000-0000000000a1";
const ME = "0190a4c0-0000-7000-8000-0000000000b9";

function threadOf(
  id: string,
  { quote, bodies }: { quote: string; bodies: readonly string[] },
): CommentThread {
  return {
    id,
    taskId: TASK_ID,
    path: "plan.md",
    anchor: { unit: "block", exact: quote, prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt: null,
    comments: bodies.map((body, index) => ({
      writtenWith: null,
      id: `${id}-${index}`,
      author: { id: ADA, name: "Ada" },
      body,
      createdAt: "2026-11-20T10:00:00.000Z",
      editedAt: null,
      deleted: false,
    })),
  };
}

const NEAR = threadOf("t1", {
  quote: "the window",
  bodies: ["Too short", "Agreed", "Fixed"],
});
const FAR = threadOf("t2", { quote: "the retry", bodies: ["Why three?"] });
const GONE = threadOf("t3", {
  quote: "a sentence now gone",
  bodies: ["Still true?"],
});
const DONE = {
  ...threadOf("t4", { quote: "the budget", bodies: ["Done"] }),
  resolvedAt: "x",
};

function menu({
  open = [NEAR, FAR],
  outdated = [GONE],
  resolved = [DONE],
  selected = null,
  unread = new Set(),
  authorId = ME,
}: MenuOptions = {}) {
  const calls = {
    onChoose: vi.fn<(thread: CommentThread) => void>(),
    onMarkUnread: vi.fn<(thread: CommentThread, commentId: string) => void>(),
    onMarkAllRead: vi.fn<() => void>(),
    onReopen: vi.fn<(thread: CommentThread) => void>(),
    onCopyAll: vi.fn<() => void>(),
  };
  render(
    <TooltipProvider>
      <CommentsMenu
        open={open}
        outdated={outdated}
        resolved={resolved}
        selected={selected}
        unread={unread}
        authorId={authorId}
        now={NOW}
        {...calls}
      />
    </TooltipProvider>,
  );
  return calls;
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(70);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("lists the open threads, then the outdated ones, then the resolved ones", () => {
  menu();

  expect(screen.getByText("Comments")).toBeInTheDocument();
  expect(screen.getByText("3")).toBeInTheDocument();
  expect(
    screen.getAllByRole("list").map((list) => list.getAttribute("aria-label")),
  ).toEqual(["Open comments", "Outdated comments", "Resolved comments"]);
  const open = within(screen.getByRole("list", { name: "Open comments" }));
  expect(open.getAllByRole("button").map((row) => row.textContent)).toEqual([
    "AAda2h2 repliesthe windowToo short",
    "AAda2hthe retryWhy three?",
  ]);
  expect(screen.getByText("· the quoted text changed")).toBeInTheDocument();
  expect(
    within(screen.getByRole("list", { name: "Resolved comments" })).getByText(
      "the budget",
    ),
  ).toBeInTheDocument();
});

it("strikes the quote of an outdated thread", () => {
  menu();

  expect(screen.getByText("a sentence now gone")).toHaveClass("line-through");
  expect(screen.getByText("the window")).not.toHaveClass("line-through");
});

it("marks the selected thread and chooses the one clicked", () => {
  const { onChoose } = menu({ selected: FAR.id });

  const chosen = screen.getByRole("button", { name: /the retry/ });
  expect(chosen).toHaveAttribute("aria-current", "true");
  expect(chosen).toHaveAttribute("data-open");
  expect(
    screen.getByRole("button", { name: /the window/ }),
  ).not.toHaveAttribute("aria-current");

  fireEvent.click(screen.getByRole("button", { name: /a sentence now gone/ }));

  expect(onChoose).toHaveBeenCalledWith(GONE);
});

it("offers only Reopen on a resolved thread", () => {
  const { onChoose, onReopen } = menu();
  const resolved = within(
    screen.getByRole("list", { name: "Resolved comments" }),
  );

  expect(resolved.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(
    resolved.getByRole("button", { name: 'Reopen the thread on "the budget"' }),
  );

  expect(onReopen).toHaveBeenCalledWith(DONE);
  expect(onChoose).not.toHaveBeenCalled();
});

it("copies all comments from the header", () => {
  const { onCopyAll } = menu();

  fireEvent.click(screen.getByRole("button", { name: "Copy all for agent" }));

  expect(onCopyAll).toHaveBeenCalledOnce();
});

it("hides Copy all and the outdated group with no open thread", () => {
  menu({ open: [], outdated: [] });

  expect(screen.getByText("0")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Copy all for agent" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("list", { name: "Outdated comments" }),
  ).not.toBeInTheDocument();
});

it("says how to comment when the document has no thread", () => {
  menu({ open: [], outdated: [], resolved: [] });

  expect(
    screen.getByText(
      "No comments yet. Select a passage in the document, then Comment.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
});

it("renders the inline Markdown of a thread's first comment, its links as plain text inside the row", () => {
  const settled = {
    ...threadOf("t6", { quote: "the cache", bodies: ["**Done** in `v2`"] }),
    resolvedAt: "x",
  };
  menu({
    open: [
      threadOf("t5", {
        quote: "the flag",
        bodies: ["Drop `legacy_mode`, see [the issue](https://example.com/1)"],
      }),
    ],
    outdated: [],
    resolved: [settled],
  });

  const row = screen.getByRole("button", { name: /the flag/ });
  expect(within(row).getByText("legacy_mode").tagName).toBe("CODE");
  expect(row).toHaveTextContent("Drop legacy_mode, see the issue");
  expect(within(row).queryByRole("link")).not.toBeInTheDocument();
  const resolved = screen.getByRole("list", { name: "Resolved comments" });
  expect(within(resolved).getByText("Done").tagName).toBe("STRONG");
  expect(within(resolved).getByText("v2").tagName).toBe("CODE");
});

it("wraps a long word in the preview of a thread's first comment and clamps it, open or resolved", () => {
  const url = `https://auth.example/callback?state=${"a1b2c3d4e5f6".repeat(8)}`;
  const word = "a".repeat(300);
  menu({
    open: [threadOf("t7", { quote: "the callback", bodies: [url] })],
    outdated: [],
    resolved: [
      {
        ...threadOf("t8", { quote: "the token", bodies: [word] }),
        resolvedAt: "x",
      },
    ],
  });

  const preview = screen.getByText(url);
  expect(preview).toHaveClass("line-clamp-2", "wrap-anywhere");
  expect(preview).not.toHaveClass("block");
  const resolved = screen.getByText(word);
  expect(resolved).toHaveClass("line-clamp-1", "wrap-anywhere");
  expect(resolved).not.toHaveClass("block");
});

it("dots an unread thread and bolds its author, and marks every thread read from the header", () => {
  const { onMarkAllRead } = menu({ unread: new Set([FAR.id]) });

  const open = within(screen.getByRole("list", { name: "Open comments" }));
  const [near, far] = open.getAllByRole("button");
  expect(
    within(far ?? document.body).getByRole("img", { name: "Unread comments" }),
  ).toHaveClass("bg-brand");
  expect(within(far ?? document.body).getByText("Ada")).toHaveClass(
    "font-semibold",
  );
  expect(
    within(near ?? document.body).queryByRole("img", {
      name: "Unread comments",
    }),
  ).not.toBeInTheDocument();
  expect(within(near ?? document.body).getByText("Ada")).toHaveClass(
    "font-medium",
  );

  fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));

  expect(onMarkAllRead).toHaveBeenCalledOnce();
});

it("offers no Mark all as read while every thread is read", () => {
  menu();

  expect(
    screen.queryByRole("button", { name: "Mark all as read" }),
  ).not.toBeInTheDocument();
});

it("marks a thread unread from its first comment someone else wrote, on a right click", async () => {
  const { onMarkUnread } = menu();

  fireEvent.contextMenu(screen.getByText("the window"));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Mark as unread" }),
  );

  expect(onMarkUnread).toHaveBeenCalledExactlyOnceWith(NEAR, "t1-0");
});

it("greys out Mark as unread on a thread I wrote alone", async () => {
  const { onMarkUnread } = menu({ authorId: ADA });

  fireEvent.contextMenu(screen.getByText("the window"));
  const item = await screen.findByRole("menuitem", { name: "Mark as unread" });
  fireEvent.click(item);

  expect(item).toHaveAttribute("aria-disabled", "true");
  expect(onMarkUnread).not.toHaveBeenCalled();
});

function manyThreads(prefix: string, count: number): CommentThread[] {
  return Array.from({ length: count }, (_, index) =>
    threadOf(`${prefix}-${String(index)}`, {
      quote: `${prefix} quote ${String(index)}`,
      bodies: ["Why?"],
    }),
  );
}

it("mounts only the threads near the screen, keeps the one that has the focus, and reaches the last of each group", () => {
  const { onChoose, onReopen } = menu({
    open: manyThreads("open", 500),
    outdated: [],
    resolved: manyThreads("done", 500),
  });
  const open = screen.getByRole("list", { name: "Open comments" });
  expect(within(open).getAllByRole("listitem").length).toBeLessThan(40);
  const first = within(open).getByRole("button", { name: /open quote 0/ });
  act(() => {
    first.focus();
  });

  const scroller = screen.getByTestId("comments-scroll");
  scroller.scrollTop = 500 * 70;
  fireEvent.scroll(scroller);

  expect(first).toHaveFocus();
  fireEvent.click(within(open).getByRole("button", { name: /open quote 499/ }));
  expect(onChoose).toHaveBeenCalledWith(
    expect.objectContaining({ id: "open-499" }),
  );
  const resolved = screen.getByRole("list", { name: "Resolved comments" });
  expect(within(resolved).getAllByRole("listitem").length).toBeLessThan(40);
  fireEvent.click(
    within(resolved).getByRole("button", {
      name: 'Reopen the thread on "done quote 499"',
    }),
  );
  expect(onReopen).toHaveBeenCalledWith(
    expect.objectContaining({ id: "done-499" }),
  );
});
