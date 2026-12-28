import type { Comment, CommentThread } from "@repo/sdk";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { ThreadCard } from "~/features/comments/components/thread/thread-card";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

afterEach(() => {
  vi.restoreAllMocks();
});

const NOW = new Date("2026-11-20T12:00:00.000Z");
const ADA_ID = "0190a4c0-0000-7000-8000-0000000000c1";

type EditedBody = { commentId: string; body: string };

function commentOf({
  id,
  name,
  body,
}: {
  id: string;
  name: string;
  body: string;
}): Comment {
  return {
    writtenWith: null,
    id,
    author: { id: `0190a4c0-0000-7000-8000-0000000000${id}`, name },
    body,
    createdAt: "2026-11-20T10:00:00.000Z",
    editedAt: null,
    deleted: false,
  };
}

function threadOf(comments: readonly Comment[]): CommentThread {
  return {
    id: "0190a4c0-0000-7000-8000-000000000071",
    taskId: "0190a4c0-0000-7000-8000-000000000001",
    path: "plan.md",
    anchor: { unit: "block", exact: "the plan", prefix: null, suffix: null },
    createdAt: "2026-11-20T10:00:00.000Z",
    resolvedAt: null,
    comments: [...comments],
  };
}

const DISCUSSED = threadOf([
  commentOf({ id: "c1", name: "Ada", body: "Is this right?" }),
  commentOf({ id: "c2", name: "Grace", body: "Yes" }),
  commentOf({ id: "c3", name: "Linus", body: "Ship it" }),
]);

function cardOf({
  docKey = "task\nplan.md",
  expanded,
  outdated = false,
  raised,
  onSelect = () => undefined,
  onReply = () => undefined,
  onResolve = () => undefined,
  onEdit = () => undefined,
  onDelete = () => undefined,
  onMarkUnread = () => undefined,
  newFrom = null,
  thread = DISCUSSED,
}: {
  docKey?: string;
  expanded: boolean;
  outdated?: boolean;
  raised?: boolean;
  onSelect?: () => void;
  onReply?: (body: string) => void;
  onResolve?: () => void;
  onEdit?: (edit: EditedBody) => void;
  onDelete?: (commentId: string) => void;
  onMarkUnread?: (commentId: string) => void;
  newFrom?: string | null;
  thread?: CommentThread;
}) {
  return (
    <TooltipProvider>
      <ThreadCard
        docKey={docKey}
        thread={thread}
        expanded={expanded}
        outdated={outdated}
        {...(raised === undefined ? {} : { raised })}
        now={NOW}
        me={ADA_ID}
        onSelect={onSelect}
        onReply={onReply}
        onResolve={onResolve}
        onEdit={onEdit}
        onDelete={onDelete}
        newFrom={newFrom}
        onMarkUnread={onMarkUnread}
      />
    </TooltipProvider>
  );
}

function follows(later: Node, earlier: Node): boolean {
  return (
    (earlier.compareDocumentPosition(later) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

it("shows only the first comment, clamped, and how many replies follow, when collapsed", () => {
  const onSelect = vi.fn();
  render(cardOf({ expanded: false, onSelect }));

  const card = screen.getByRole("article", {
    name: 'Comment thread on "the plan"',
  });
  expect(within(card).getByText("Is this right?")).toHaveClass("line-clamp-3");
  expect(within(card).queryByText("Yes")).not.toBeInTheDocument();
  expect(within(card).getByText("2 replies")).toBeInTheDocument();
  expect(within(card).queryByRole("textbox")).not.toBeInTheDocument();
  expect(card).not.toHaveAttribute("aria-current");

  fireEvent.click(
    within(card).getByRole("button", { name: "Open the thread by Ada" }),
  );
  expect(onSelect).toHaveBeenCalledOnce();
});

it("shows every comment and a reply field when expanded", () => {
  render(cardOf({ expanded: true }));

  const card = screen.getByRole("article");
  expect(card).toHaveAttribute("aria-current", "true");
  expect(within(card).getByText("Is this right?")).not.toHaveClass(
    "line-clamp-3",
  );
  expect(within(card).getByText("Ship it")).toBeInTheDocument();
  expect(within(card).queryByText("2 replies")).not.toBeInTheDocument();
  expect(
    within(card).getByRole("textbox", { name: "Reply" }),
  ).toBeInTheDocument();
});

it("wraps a long word inside the card", () => {
  const url = `https://auth.example/callback?state=${"a1b2c3d4e5f6".repeat(8)}`;
  render(
    cardOf({
      expanded: true,
      thread: threadOf([commentOf({ id: "c1", name: "Ada", body: url })]),
    }),
  );

  expect(screen.getByText(url)).toHaveClass("wrap-anywhere");
});

const LONG_BODY = Array.from(
  { length: 14 },
  (_, index) => `Point ${index + 1}: the redirect must survive a refresh.`,
).join("\n");

it("folds a comment longer than six lines, with Show more and Show less", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(420);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
  render(
    cardOf({
      expanded: true,
      thread: threadOf([commentOf({ id: "c1", name: "Ada", body: LONG_BODY })]),
    }),
  );

  const body = screen.getByText(/Point 14:/);
  expect(body).toHaveClass("max-h-[6lh]");
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(body).not.toHaveClass("max-h-[6lh]");
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(body).toHaveClass("max-h-[6lh]");
  expect(screen.getByRole("button", { name: "Show more" })).toBeInTheDocument();
});

it("offers no Show more on a comment that fits in six lines", () => {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(120);
  render(cardOf({ expanded: true }));

  expect(
    screen.queryByRole("button", { name: "Show more" }),
  ).not.toBeInTheDocument();
});

it("sends the trimmed reply with ⌘ ↵ and empties the field", () => {
  const onReply = vi.fn<(body: string) => void>();
  render(cardOf({ docKey: "task\nsend.md", expanded: true, onReply }));
  const field = screen.getByRole("textbox", { name: "Reply" });

  fireEvent.change(field, { target: { value: "  Agreed  " } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  expect(onReply).toHaveBeenCalledWith("Agreed");
  expect(field).toHaveValue("");
});

it("shows ⌘ ↵ inside the Reply button, which keeps its name", () => {
  render(cardOf({ docKey: "task\nhint.md", expanded: true }));
  fireEvent.focus(screen.getByRole("textbox", { name: "Reply" }));

  const send = screen.getByRole("button", { name: "Reply" });
  expect(send).toHaveTextContent("⌘↵");
  expect(send).toHaveAttribute("aria-keyshortcuts", "Meta+Enter");
});

it("sends nothing while the reply is empty", () => {
  const onReply = vi.fn<(body: string) => void>();
  render(cardOf({ docKey: "task\nempty.md", expanded: true, onReply }));
  const field = screen.getByRole("textbox", { name: "Reply" });

  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: "   " } });
  const send = screen.getByRole("button", { name: "Reply" });
  expect(send).toHaveAttribute("aria-disabled", "true");

  fireEvent.click(send);
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
  expect(onReply).not.toHaveBeenCalled();
});

it("keeps the reply being written when the card mounts again", () => {
  const view = render(cardOf({ docKey: "task\nkept.md", expanded: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Reply" }), {
    target: { value: "Half a thought" },
  });
  view.unmount();

  render(cardOf({ docKey: "task\nkept.md", expanded: true }));

  expect(screen.getByRole("textbox", { name: "Reply" })).toHaveValue(
    "Half a thought",
  );
});

it("drops the reply on Escape", () => {
  render(cardOf({ docKey: "task\nescape.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });

  fireEvent.change(field, { target: { value: "Never mind" } });
  fireEvent.keyDown(field, { key: "Escape" });

  expect(field).toHaveValue("");
});

it("keeps an empty reply field open while the press that took its focus is held, and folds it on release, so the text under the pointer stays put", () => {
  render(cardOf({ docKey: "task\nheld.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });
  fireEvent.focus(field);
  expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

  fireEvent.pointerDown(document.body);
  fireEvent.blur(field);

  expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  expect(field).toHaveClass("min-h-13");

  fireEvent.pointerUp(window);

  expect(
    screen.queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument();
  expect(field).toHaveClass("min-h-0");
});

it("folds an empty reply field when the press that took its focus is cancelled", () => {
  render(cardOf({ docKey: "task\ncancelled.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });
  fireEvent.focus(field);

  fireEvent.pointerDown(document.body);
  fireEvent.blur(field);
  fireEvent.pointerCancel(window);

  expect(
    screen.queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument();
});

it("folds an empty reply field when the window loses the focus before the press that took it is released", () => {
  render(cardOf({ docKey: "task\nswitched.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });
  fireEvent.focus(field);

  fireEvent.pointerDown(document.body);
  fireEvent.blur(field);
  fireEvent.blur(window);

  expect(
    screen.queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument();
});

it("folds an empty reply field at once when it loses the focus with no press held", () => {
  render(cardOf({ docKey: "task\ntab.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });
  fireEvent.focus(field);

  fireEvent.blur(field);

  expect(
    screen.queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument();
});

it("keeps a reply being written open after the press that took its focus is released", () => {
  render(cardOf({ docKey: "task\ndraft.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: "Half a thought" } });

  fireEvent.pointerDown(document.body);
  fireEvent.blur(field);
  fireEvent.pointerUp(window);

  expect(field).toHaveValue("Half a thought");
  expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
});

function openMenu(): void {
  fireEvent.keyDown(screen.getByRole("button", { name: "Comment actions" }), {
    key: "Enter",
  });
}

it("resolves from the footer of an open thread", () => {
  const onResolve = vi.fn();
  render(cardOf({ expanded: true, onResolve }));

  fireEvent.click(screen.getByRole("button", { name: "Resolve" }));

  expect(onResolve).toHaveBeenCalledOnce();
});

it("keeps the reply field focused and open when Resolve is pressed, so the footer stays under the pointer", () => {
  render(cardOf({ docKey: "task\npress.md", expanded: true }));
  const field = screen.getByRole("textbox", { name: "Reply" });
  field.focus();

  const pressed = fireEvent.mouseDown(
    screen.getByRole("button", { name: "Resolve" }),
  );

  expect(pressed).toBe(false);
  expect(field).toHaveFocus();
});

it("offers the actions only on my own comments, in an open thread", () => {
  const { rerender } = render(cardOf({ expanded: false }));
  expect(
    screen.queryByRole("button", { name: "Comment actions" }),
  ).not.toBeInTheDocument();

  rerender(cardOf({ expanded: true }));

  expect(
    screen.getAllByRole("button", { name: "Comment actions" }),
  ).toHaveLength(1);
});

it("edits my comment in place and saves the new body", () => {
  const onEdit = vi.fn<(edit: EditedBody) => void>();
  render(cardOf({ docKey: "task\nedit.md", expanded: true, onEdit }));

  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
  const field = screen.getByRole("textbox", { name: "Edit comment" });
  expect(field).toHaveValue("Is this right?");
  fireEvent.change(field, { target: { value: "Is this still right?" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(onEdit).toHaveBeenCalledWith({
    commentId: "c1",
    body: "Is this still right?",
  });
  expect(
    screen.queryByRole("textbox", { name: "Edit comment" }),
  ).not.toBeInTheDocument();
});

it("leaves the body as it was when the edit is cancelled", () => {
  const onEdit = vi.fn<(edit: EditedBody) => void>();
  render(cardOf({ docKey: "task\ncancel.md", expanded: true, onEdit }));

  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Edit comment" }), {
    key: "Escape",
  });

  expect(onEdit).not.toHaveBeenCalled();
  expect(screen.getByText("Is this right?")).toBeInTheDocument();
});

async function askToDelete(): Promise<HTMLElement> {
  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  return screen.findByRole("dialog", { name: "Delete this comment?" });
}

it("asks before deleting my comment, then deletes it and moves on to the reply field", async () => {
  const onDelete = vi.fn<(commentId: string) => void>();
  render(cardOf({ expanded: true, onDelete }));

  const dialog = await askToDelete();
  expect(onDelete).not.toHaveBeenCalled();
  expect(dialog).toHaveTextContent("The rest of the thread stays.");
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));

  expect(onDelete).toHaveBeenCalledWith("c1");
  await waitFor(() => {
    expect(screen.getByRole("textbox", { name: "Reply" })).toHaveFocus();
  });
});

it("confirms the deletion with ⌘↵", async () => {
  const onDelete = vi.fn<(commentId: string) => void>();
  render(cardOf({ expanded: true, onDelete }));

  await askToDelete();
  fireEvent.keyDown(window, { key: "Enter", metaKey: true });

  expect(onDelete).toHaveBeenCalledWith("c1");
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("keeps my comment and gives the focus back to its menu when the deletion is cancelled", async () => {
  const onDelete = vi.fn<(commentId: string) => void>();
  render(cardOf({ expanded: true, onDelete }));

  const dialog = await askToDelete();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

  await waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Comment actions" }),
    ).toHaveFocus();
  });
  expect(onDelete).not.toHaveBeenCalled();
  expect(screen.getByText("Is this right?")).toBeInTheDocument();
});

it("says the thread goes too and moves on to the document when the last comment left is deleted", async () => {
  const onDelete = vi.fn<(commentId: string) => void>();
  render(
    <div role="document" aria-label="plan.md" tabIndex={-1}>
      {cardOf({
        expanded: true,
        onDelete,
        thread: threadOf([
          {
            ...commentOf({ id: "c0", name: "Grace", body: "Gone" }),
            deleted: true,
          },
          commentOf({ id: "c1", name: "Ada", body: "Is this right?" }),
        ]),
      })}
    </div>,
  );

  const dialog = await askToDelete();
  expect(dialog).toHaveTextContent(
    "It is the last comment of its thread, so the thread goes too.",
  );
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));

  expect(onDelete).toHaveBeenCalledWith("c1");
  await waitFor(() => {
    expect(screen.getByRole("document", { name: "plan.md" })).toHaveFocus();
  });
});

it("moves on to the document when the thread goes away with its last comment", async () => {
  const LONE = threadOf([
    commentOf({ id: "c1", name: "Ada", body: "Is this right?" }),
  ]);
  function Reader() {
    const [thread, setThread] = useState<CommentThread | null>(LONE);
    return (
      <div role="document" aria-label="plan.md" tabIndex={-1}>
        {thread === null
          ? null
          : cardOf({
              expanded: true,
              thread,
              onDelete: () => {
                setThread(null);
              },
            })}
      </div>
    );
  }
  render(<Reader />);

  const dialog = await askToDelete();
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));

  expect(screen.queryByRole("article")).not.toBeInTheDocument();
  await waitFor(() => {
    expect(screen.getByRole("document", { name: "plan.md" })).toHaveFocus();
  });
});

it("gives the focus back to the comment's menu when the deletion is dismissed with Escape", async () => {
  const onDelete = vi.fn<(commentId: string) => void>();
  render(cardOf({ expanded: true, onDelete }));

  const dialog = await askToDelete();
  fireEvent.keyDown(dialog, { key: "Escape" });

  await waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Comment actions" }),
    ).toHaveFocus();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(onDelete).not.toHaveBeenCalled();
});

it("closes the confirmation when its comment is deleted under it, and does not bring it back with the comment", async () => {
  const { rerender } = render(cardOf({ expanded: true }));

  await askToDelete();
  rerender(
    cardOf({
      expanded: true,
      thread: threadOf([
        {
          ...commentOf({ id: "c1", name: "Ada", body: "Gone" }),
          deleted: true,
        },
        commentOf({ id: "c2", name: "Grace", body: "Yes" }),
      ]),
    }),
  );

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  rerender(cardOf({ expanded: true }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("closes the confirmation when the thread collapses under it", async () => {
  const { rerender } = render(cardOf({ expanded: true }));

  await askToDelete();
  rerender(cardOf({ expanded: false }));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  rerender(cardOf({ expanded: true }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps the confirmation open while another comment of the thread changes", async () => {
  const onDelete = vi.fn<(commentId: string) => void>();
  const { rerender } = render(cardOf({ expanded: true, onDelete }));

  const dialog = await askToDelete();
  rerender(
    cardOf({
      expanded: true,
      onDelete,
      thread: threadOf([
        commentOf({ id: "c1", name: "Ada", body: "Is this right?" }),
        commentOf({ id: "c2", name: "Grace", body: "Yes, edited" }),
      ]),
    }),
  );

  expect(dialog).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));
  expect(onDelete).toHaveBeenCalledWith("c1");
});

it("says an outdated thread's quote changed and strikes it", () => {
  render(cardOf({ expanded: false, outdated: true }));

  expect(screen.getByText("Outdated")).toBeInTheDocument();
  expect(screen.getByText("The quoted text changed")).toBeInTheDocument();
  expect(screen.getByText("the plan")).toHaveClass("line-through");
});

it.each<{
  sits: string;
  card: { expanded: boolean; raised?: boolean };
  lift: "flat" | "raised";
}>([
  {
    sits: "open and asked to rise",
    card: { expanded: true, raised: true },
    lift: "raised",
  },
  {
    sits: "collapsed and asked to rise",
    card: { expanded: false, raised: true },
    lift: "flat",
  },
  {
    sits: "open and not asked to rise",
    card: { expanded: true, raised: false },
    lift: "flat",
  },
  { sits: "open with no lift asked", card: { expanded: true }, lift: "flat" },
])("with the card $sits, says how high it sits", ({ card, lift }) => {
  render(cardOf(card));

  expect(
    screen.getByRole("article", { name: 'Comment thread on "the plan"' }),
  ).toHaveAttribute("data-lift", lift);
});

const FORMATTED = threadOf([
  {
    ...commentOf({
      id: "c1",
      name: "Ada",
      body: "Rename `ad_legal_notice_not_accepted`, **now**, _see_ [the spec](https://example.com/spec)",
    }),
    author: { id: ADA_ID, name: "Ada" },
  },
]);

function typed(text: string): HTMLElement {
  return screen.getByText((_, element) => element?.textContent === text, {
    selector: "[data-slot=input-group-mirror] > span",
  });
}

it("renders a comment's inline Markdown as a document does, and edits its source, styled as it is typed", () => {
  render(
    cardOf({ docKey: "task\nformatted.md", expanded: true, thread: FORMATTED }),
  );

  const card = screen.getByRole("article");
  expect(within(card).getByText("ad_legal_notice_not_accepted").tagName).toBe(
    "CODE",
  );
  expect(within(card).getByText("now").tagName).toBe("STRONG");
  expect(within(card).getByText("see").tagName).toBe("EM");
  const link = within(card).getByRole("link", { name: "the spec" });
  expect(link).toHaveAttribute("href", "https://example.com/spec");
  expect(link).toHaveAttribute("target", "_blank");
  expect(card).not.toHaveTextContent("`");

  openMenu();
  fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
  expect(screen.getByRole("textbox", { name: "Edit comment" })).toHaveValue(
    "Rename `ad_legal_notice_not_accepted`, **now**, _see_ [the spec](https://example.com/spec)",
  );
  expect(typed("`ad_legal_notice_not_accepted`")).toHaveClass("bg-muted");
  expect(typed("_see_")).toHaveClass("italic");
});

it("keeps a collapsed card's links as text, so Tab never lands under its cover", () => {
  render(cardOf({ expanded: false, thread: FORMATTED }));

  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByText("the spec").tagName).toBe("SPAN");
});

it("draws a New line above the first comment I have not read, in an open thread only", () => {
  const { rerender } = render(cardOf({ expanded: false, newFrom: "c2" }));
  expect(
    screen.queryByRole("separator", { name: "Unread comments" }),
  ).not.toBeInTheDocument();

  rerender(cardOf({ expanded: true, newFrom: "c2" }));

  const line = screen.getByRole("separator", { name: "Unread comments" });
  expect(line).toHaveTextContent("New");
  expect(follows(line, screen.getByText("Is this right?"))).toBe(true);
  expect(follows(screen.getByText("Yes"), line)).toBe(true);
});

it("draws no New line once the thread is read", () => {
  render(cardOf({ expanded: true }));

  expect(
    screen.queryByRole("separator", { name: "Unread comments" }),
  ).not.toBeInTheDocument();
});

it("marks the thread unread from a comment someone else wrote, on a right click", async () => {
  const onMarkUnread = vi.fn<(commentId: string) => void>();
  render(cardOf({ expanded: true, onMarkUnread }));

  fireEvent.contextMenu(screen.getByText("Yes"));
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Mark as unread" }),
  );

  expect(onMarkUnread).toHaveBeenCalledExactlyOnceWith("c2");
});

it("greys out Mark as unread on my own comment", async () => {
  const onMarkUnread = vi.fn<(commentId: string) => void>();
  render(cardOf({ expanded: true, onMarkUnread }));

  fireEvent.contextMenu(screen.getByText("Is this right?"));
  const item = await screen.findByRole("menuitem", { name: "Mark as unread" });
  expect(item).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(item);

  expect(onMarkUnread).not.toHaveBeenCalled();
});

it("names the AI that wrote a comment after its author", () => {
  const byAgent = commentOf({ id: "c1", name: "Marie", body: "Fixed." });
  render(
    cardOf({
      expanded: true,
      thread: threadOf([
        { ...byAgent, writtenWith: "Claude" },
        commentOf({ id: "c2", name: "Grace", body: "Thanks" }),
      ]),
    }),
  );

  const card = screen.getByRole("article");
  expect(within(card).getByText("via Claude")).toBeInTheDocument();
  expect(within(card).getByText("Grace")).toBeInTheDocument();
});
