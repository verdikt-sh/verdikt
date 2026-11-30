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
import { type ReactNode, StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CommentSurfaceProvider } from "~/components/app-shell/comment-surface";
import { TooltipProvider } from "~/components/ui/tooltip";
import { DocumentComments } from "~/features/comments/components/thread/document-comments";
import { useColumnHeights } from "~/features/comments/hooks/use-column-heights";
import type * as ColumnCards from "~/features/comments/lib/column-cards";
import { commentsForAgent } from "~/features/comments/lib/comments-for-agent";
import { useColumnGeometryActions } from "~/hooks/use-comment-column";
import {
  useCommentDraft,
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import type {
  AnchorCapture,
  AnchoredThread,
  ColumnBand,
} from "~/lib/comment-anchor";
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
    },
    sync: { mode: () => host.pending() },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: "darwin",
  };
});

vi.mock("~/lib/notify", () => ({
  notifySaveRefused: notices.refused,
  notify: notices.notify,
  notifyUndoable: notices.undoable,
  notifyDismissible: notices.dismissible,
}));

const layout = vi.hoisted(() => ({ placements: 0 }));

vi.mock("~/features/comments/lib/column-cards", async (original) => {
  const cards = await original<typeof ColumnCards>();
  return {
    ...cards,
    placeCards: (...input: Parameters<typeof cards.placeCards>) => {
      layout.placements += 1;
      return cards.placeCards(...input);
    },
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const KEY = `${TASK_ID}\nplan.md`;
const writeText = vi.fn<(text: string) => Promise<void>>();
const ADA: CommentAuthor = {
  id: "0190a4c0-0000-7000-8000-0000000000a1",
  name: "Ada",
};

const CAPTURE: AnchorCapture = {
  anchor: { unit: "block", exact: "the window", prefix: "", suffix: "" },
  placement: { block: 2, unit: 0, start: 0, end: 10 },
};

const EVERY_ROW: ColumnBand = { start: 0, end: Infinity };

const observers = new Set<RecordingResizeObserver>();
let observations = 0;

let queryClient: QueryClient;
let column: HTMLElement;

class RecordingResizeObserver {
  public readonly targets = new Set<Element>();

  public constructor(private readonly callback: ResizeObserverCallback) {
    observers.add(this);
  }

  public observe(target: Element): void {
    if (target.matches("[data-column-card]")) observations += 1;
    this.targets.add(target);
  }

  public unobserve(target: Element): void {
    this.targets.delete(target);
  }

  public disconnect(): void {
    this.targets.clear();
    observers.delete(this);
  }

  public notify(entries: readonly ResizeObserverEntry[]): void {
    const seen = entries.filter((entry) => this.targets.has(entry.target));
    if (seen.length > 0) this.callback(seen, this);
  }
}

function observed(): Element[] {
  return [...observers]
    .flatMap((observer) => [...observer.targets])
    .filter((target) => target.matches("[data-column-card]"));
}

function columnRoot(): HTMLElement {
  return within(column).getByRole("complementary", { name: "Comments" });
}

function bottomGroup(): Element {
  const group = [...observers]
    .flatMap((observer) => [...observer.targets])
    .find((target) => !target.matches("[data-column-card]"));
  if (group === undefined) throw new Error("the bottom group is not observed");
  return group;
}

function resize(
  entries: readonly { target: Element; borderBoxSize: unknown[] }[],
): void {
  act(() => {
    for (const observer of observers) {
      observer.notify(entries as unknown as ResizeObserverEntry[]);
    }
  });
}

function sizedTo(heights: Record<string, number>): {
  target: Element;
  borderBoxSize: unknown[];
}[] {
  return observed().map((target) => ({
    target,
    borderBoxSize: [
      {
        blockSize:
          heights[
            within(target as HTMLElement)
              .getByRole("article")
              .getAttribute("aria-label") ?? ""
          ] ?? 96,
        inlineSize: 288,
      },
    ],
  }));
}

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
const GONE = threadOf("0190a4c0-0000-7000-8000-000000000074", "gone");
const DONE = {
  ...threadOf("0190a4c0-0000-7000-8000-000000000075", "done"),
  resolvedAt: "2026-11-21T10:00:00.000Z",
};
const PLACED = new Map<string, AnchoredThread | null>([
  [NEAR.id, placedAt(1)],
  [ALSO.id, placedAt(1)],
  [FAR.id, placedAt(4)],
  [GONE.id, null],
]);

function columnOf(): ReactNode {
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
            under: null,
            end: null,
            menu: null,
            closeMenu: () => undefined,
            column,
          }}
        >
          <DocumentComments />
        </CommentSurfaceProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function selectThread(threadId: string | null): void {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.select(KEY, threadId);
  });
}

function placeAnchors(
  draft: number | null = null,
  band: ColumnBand = EVERY_ROW,
): void {
  const { result } = renderHook(() => useColumnGeometryActions());
  act(() => {
    result.current.place(KEY, {
      tops: new Map([
        [NEAR.id, 100],
        [ALSO.id, 100],
        [FAR.id, 400],
        [GONE.id, 700],
      ]),
      draft,
      band,
    });
  });
}

function composeDraft(): void {
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.compose(KEY, CAPTURE);
  });
}

function listThreads(threads: readonly CommentThread[]): void {
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [...threads],
  });
}

function cardStates(): (string | null)[] {
  return [...column.querySelectorAll("[data-column-card]")].map((card) =>
    card.getAttribute("data-state"),
  );
}

function emptyStrips(): HTMLElement[] {
  return [
    within(column).getByText("Comments"),
    within(column).getByRole("region", { name: "Outdated comments" }),
  ].flatMap((inner) => inner.parentElement ?? []);
}

function cardTops(): Record<string, string> {
  return Object.fromEntries(
    [...column.querySelectorAll<HTMLElement>("[data-column-card]")].map(
      (card) => [
        within(card).queryByRole("article")?.getAttribute("aria-label") ??
          "the composer",
        card.style.getPropertyValue("--card-top"),
      ],
    ),
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
    threads: [NEAR, ALSO, FAR, GONE],
  });
  queryClient.setQueryData(commentAuthorQuery().queryKey, ADA);
  host.pending.mockReturnValue(new Promise(() => undefined));
  host.reopen.mockReset();
  host.createThread.mockReset();
  host.createThread.mockReturnValue(new Promise(() => undefined));
  notices.notify.mockReset();
  writeText.mockReset();
  writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  column = document.createElement("div");
  document.body.append(column);
  placeAnchors();
});

afterEach(() => {
  vi.unstubAllGlobals();
  observers.clear();
  observations = 0;
  selectThread(null);
  const { result } = renderHook(() => useColumnGeometryActions());
  act(() => {
    result.current.forget(KEY);
  });
  column.remove();
});

it("draws a card for each open thread beside its passage, stacked without overlap", () => {
  render(columnOf());

  expect(cardTops()).toEqual({
    'Comment thread on "near"': "94px",
    'Comment thread on "also"': "198px",
    'Comment thread on "far"': "394px",
  });
});

it("lists an outdated thread at the bottom, not among the cards, even with a measured top", () => {
  render(columnOf());

  expect(cardTops()).not.toHaveProperty(['Comment thread on "gone"']);
  expect(
    within(screen.getByRole("region", { name: "Outdated comments" })).getByRole(
      "article",
      { name: 'Comment thread on "gone"' },
    ),
  ).toBeInTheDocument();
});

it("opens an outdated thread chosen elsewhere in the group at the bottom", () => {
  selectThread(GONE.id);
  render(columnOf());

  expect(
    within(screen.getByRole("region", { name: "Outdated comments" })).getByRole(
      "article",
      { name: 'Comment thread on "gone"' },
    ),
  ).toHaveAttribute("aria-current", "true");
});

it("counts every open thread in its header, outdated included, and copies them all", () => {
  render(columnOf());

  expect(within(column).getByText("Comments")).toBeInTheDocument();
  expect(within(column).getByText("4")).toBeInTheDocument();
  fireEvent.click(
    within(column).getByRole("button", {
      name: "Copy all for agent",
    }),
  );

  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    commentsForAgent({
      path: "plan.md",
      threads: [NEAR, ALSO, FAR, GONE],
      outdated: new Set([GONE.id]),
    }),
  );
});

it("says how to comment while the document has no thread and no draft", () => {
  listThreads([]);
  const { rerender } = render(columnOf());

  expect(
    within(column).getByText(
      "No comments yet. Select a passage in the document, then Comment.",
    ),
  ).toBeInTheDocument();
  expect(
    within(column).queryByRole("button", {
      name: "Copy all for agent",
    }),
  ).not.toBeInTheDocument();

  composeDraft();
  rerender(columnOf());

  expect(
    within(column).queryByText(
      "No comments yet. Select a passage in the document, then Comment.",
    ),
  ).not.toBeInTheDocument();
});

it("pins the composer beside its quote and keeps the other cards", () => {
  placeAnchors(300);
  composeDraft();
  render(columnOf());

  expect(
    within(column).getByRole("group", { name: "New comment" }),
  ).toBeInTheDocument();
  expect(cardTops()).toEqual({
    "the composer": "294px",
    'Comment thread on "near"': "48px",
    'Comment thread on "also"': "152px",
    'Comment thread on "far"': "542px",
  });
});

it("creates the thread from the column composer, and drops it on Cancel", async () => {
  placeAnchors(300);
  composeDraft();
  render(columnOf());
  const { result: draft } = renderHook(() => useCommentDraft(KEY));
  const field = within(column).getByRole("textbox", { name: "Comment" });

  fireEvent.change(field, { target: { value: "Too short?" } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  expect(draft.current).toBeNull();
  await waitFor(() => {
    expect(host.createThread).toHaveBeenCalledWith(
      expect.objectContaining({ anchor: CAPTURE.anchor }),
    );
  });

  composeDraft();
  fireEvent.click(within(column).getByRole("button", { name: "Cancel" }));
  expect(draft.current).toBeNull();
  expect(
    within(column).queryByRole("group", { name: "New comment" }),
  ).not.toBeInTheDocument();
});

it("reopens a resolved thread from the bottom of the column and selects it", async () => {
  listThreads([NEAR, ALSO, FAR, GONE, DONE]);
  host.reopen.mockResolvedValue({});
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));
  const toggle = within(column).getByRole("button", { name: "Resolved 1" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");

  fireEvent.click(toggle);
  expect(selected.current).toBeNull();
  fireEvent.click(
    within(column).getByRole("button", {
      name: 'Reopen the thread on "done"',
    }),
  );

  await waitFor(() => {
    expect(selected.current).toBe(DONE.id);
  });
  expect(host.reopen).toHaveBeenCalledWith(
    expect.objectContaining({ threadId: DONE.id }),
  );
});

it("says why and selects nothing when the reopen is refused", async () => {
  listThreads([NEAR, DONE]);
  host.reopen.mockRejectedValue(new Error("refused"));
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(within(column).getByRole("button", { name: "Resolved 1" }));
  fireEvent.click(
    within(column).getByRole("button", {
      name: 'Reopen the thread on "done"',
    }),
  );

  await waitFor(() => {
    expect(notices.notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(selected.current).toBeNull();
});

async function askToDelete(card: HTMLElement): Promise<HTMLElement> {
  fireEvent.keyDown(
    within(card).getByRole("button", { name: "Comment actions" }),
    { key: "Enter" },
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  return screen.findByRole("dialog", { name: "Delete this comment?" });
}

it("deletes a comment from its card only once the confirmation says so", async () => {
  host.delete.mockReset();
  host.delete.mockReturnValue(new Promise(() => undefined));
  selectThread(NEAR.id);
  render(columnOf());
  const card = within(column).getByRole("article", {
    name: 'Comment thread on "near"',
  });

  const asked = await askToDelete(card);
  fireEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.delete).not.toHaveBeenCalled();

  const confirmed = await askToDelete(card);
  fireEvent.click(within(confirmed).getByRole("button", { name: /^Delete/ }));

  await waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: NEAR.id,
        commentId: "0190a4c0-0000-7000-8000-0000000000c1",
      }),
    );
  });
});

it("deletes the comment of an outdated thread through the same confirmation", async () => {
  host.delete.mockReset();
  host.delete.mockReturnValue(new Promise(() => undefined));
  selectThread(GONE.id);
  render(columnOf());
  const card = within(
    within(column).getByRole("region", { name: "Outdated comments" }),
  ).getByRole("article");

  const dialog = await askToDelete(card);
  expect(dialog).toHaveTextContent(
    "It is the last comment of its thread, so the thread goes too.",
  );
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/ }));

  await waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: GONE.id }),
    );
  });
});

it("slides the cards only while the pinned card changes", () => {
  vi.useFakeTimers();
  try {
    render(columnOf());
    const root = screen.getByRole("complementary", { name: "Comments" });
    expect(root).not.toHaveAttribute("data-moving");

    selectThread(NEAR.id);
    expect(root).toHaveAttribute("data-moving");
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(root).not.toHaveAttribute("data-moving");

    const { result: geometry } = renderHook(() => useColumnGeometryActions());
    act(() => {
      geometry.current.place(KEY, {
        tops: new Map([
          [NEAR.id, 120],
          [FAR.id, 400],
        ]),
        draft: null,
        band: EVERY_ROW,
      });
    });
    expect(cardTops()).toMatchObject({ 'Comment thread on "near"': "114px" });
    expect(root).not.toHaveAttribute("data-moving");
  } finally {
    vi.useRealTimers();
  }
});

it("goes away while the cards slide without an error", () => {
  vi.useFakeTimers();
  try {
    const { unmount } = render(columnOf());
    selectThread(FAR.id);

    unmount();

    expect(() => {
      vi.advanceTimersByTime(160);
    }).not.toThrow();
  } finally {
    vi.useRealTimers();
  }
});

it("opens and raises the selected card at its passage, and moves its neighbours aside", () => {
  selectThread(ALSO.id);
  render(columnOf());

  const selected = within(column).getByRole("article", {
    name: 'Comment thread on "also"',
  });
  expect(selected).toHaveAttribute("aria-current", "true");
  expect(selected).toHaveAttribute("data-lift", "raised");
  expect(
    within(column).getByRole("article", { name: 'Comment thread on "near"' }),
  ).toHaveAttribute("data-lift", "flat");
  expect(cardTops()).toEqual({
    'Comment thread on "near"': "48px",
    'Comment thread on "also"': "152px",
    'Comment thread on "far"': "400px",
  });
});

it("selects a thread when its card is clicked", () => {
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));
  const far = within(column).getByRole("article", {
    name: 'Comment thread on "far"',
  });

  fireEvent.click(
    within(far).getByRole("button", { name: "Open the thread by Ada" }),
  );

  expect(selected.current).toBe(FAR.id);
});

it("closes the open thread on a click in the column beside the cards", () => {
  selectThread(NEAR.id);
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(
    within(column).getByRole("article", { name: 'Comment thread on "near"' }),
  );
  expect(selected.current).toBe(NEAR.id);

  fireEvent.click(screen.getByRole("complementary", { name: "Comments" }));
  expect(selected.current).toBeNull();
});

it("closes the open thread on a click in the header strip or the footer padding", () => {
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));
  const strips = emptyStrips();

  expect(strips).toHaveLength(2);
  for (const empty of strips) {
    selectThread(NEAR.id);
    fireEvent.click(empty);
    expect(selected.current).toBeNull();
  }
});

it("closes the open thread on a click on the empty-state text", () => {
  listThreads([]);
  selectThread(NEAR.id);
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(
    within(column).getByText(
      "No comments yet. Select a passage in the document, then Comment.",
    ),
  );

  expect(selected.current).toBeNull();
});

it("keeps the open thread when Copy all is pressed", () => {
  selectThread(NEAR.id);
  render(columnOf());
  const { result: selected } = renderHook(() => useSelectedThread(KEY));

  fireEvent.click(
    within(column).getByRole("button", {
      name: "Copy all for agent",
    }),
  );

  expect(selected.current).toBe(NEAR.id);
});

it("opens no thread card beside the composer", () => {
  placeAnchors(300);
  selectThread(NEAR.id);
  composeDraft();
  render(columnOf());

  expect(cardStates()).toEqual(["collapsed", "collapsed", "collapsed", "open"]);
});

it("restacks the cards below one whose measured height differs from the estimate", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  render(columnOf());

  resize(sizedTo({ 'Comment thread on "near"': 150 }));

  expect(cardTops()).toEqual({
    'Comment thread on "near"': "94px",
    'Comment thread on "also"': "252px",
    'Comment thread on "far"': "394px",
  });
});

it("still measures the cards under StrictMode", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  render(<StrictMode>{columnOf()}</StrictMode>);

  resize(sizedTo({ 'Comment thread on "near"': 150 }));

  expect(cardTops()).toMatchObject({
    'Comment thread on "also"': "252px",
  });
});

it("observes each card once, however often the column draws again", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  render(columnOf());
  expect(observations).toBe(3);

  resize(sizedTo({ 'Comment thread on "near"': 150 }));
  placeAnchors();

  expect(observations).toBe(3);
  expect(observed()).toHaveLength(3);
});

it("measures a card again when it opens", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  render(columnOf());
  const { result: heights } = renderHook(() => useColumnHeights(KEY));
  resize(sizedTo({}));

  selectThread(NEAR.id);
  resize(sizedTo({ 'Comment thread on "near"': 300 }));

  expect(heights.current.get(`${NEAR.id}:open`)).toBe(300);
  expect(heights.current.get(`${NEAR.id}:collapsed`)).toBe(96);
});

it("forgets the measured heights when the column goes", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  const { unmount } = render(columnOf());
  const { result: heights } = renderHook(() => useColumnHeights(KEY));
  resize(sizedTo({}));
  expect(heights.current.size).toBe(3);

  unmount();

  expect(heights.current.size).toBe(0);
  expect(observed()).toHaveLength(0);
});

it("reserves room below the cards for the bottom group, so the last card scrolls out from under it", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  render(columnOf());
  expect(
    within(bottomGroup() as HTMLElement).getByRole("region", {
      name: "Outdated comments",
    }),
  ).toBeInTheDocument();

  resize([
    {
      target: bottomGroup(),
      borderBoxSize: [{ blockSize: 180, inlineSize: 288 }],
    },
  ]);

  expect(columnRoot().style.getPropertyValue("--footer-room")).toBe("180px");
  expect(columnRoot().style.getPropertyValue("--cards-end")).toBe("490px");
  expect(columnRoot().className).toContain(
    "min-h-[calc(max(100%,var(--cards-end))+var(--footer-room))]",
  );
});

it("reserves no room when there is no bottom group", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  listThreads([NEAR, ALSO, FAR]);
  render(columnOf());

  expect(
    within(column).queryByRole("region", { name: "Outdated comments" }),
  ).not.toBeInTheDocument();
  expect(columnRoot().style.getPropertyValue("--footer-room")).toBe("0px");
  expect(columnRoot().style.getPropertyValue("--cards-end")).toBe("490px");
});

it("reads a card's height from its box when the observer gives no border box", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  render(columnOf());
  const near = observed().find(
    (target) =>
      within(target as HTMLElement)
        .getByRole("article")
        .getAttribute("aria-label") === 'Comment thread on "near"',
  );
  if (near === undefined) throw new Error("the near card is not observed");
  vi.spyOn(near, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 0, width: 288, height: 150 }),
  );

  resize([{ target: near, borderBoxSize: [] }]);

  expect(cardTops()).toMatchObject({
    'Comment thread on "also"': "252px",
  });
});

it("mounts only the cards beside the mounted rows, and the pinned one wherever it is", () => {
  placeAnchors(null, { start: 0, end: 150 });
  render(columnOf());

  expect(cardTops()).toEqual({ 'Comment thread on "near"': "94px" });

  selectThread(FAR.id);

  expect(cardTops()).toEqual({
    'Comment thread on "near"': "48px",
    'Comment thread on "far"': "394px",
  });
});

it("mounts and unmounts cards as the band moves, leaving the others where they are", () => {
  placeAnchors(null, { start: 0, end: 300 });
  render(columnOf());
  expect(cardTops()).toEqual({
    'Comment thread on "near"': "94px",
    'Comment thread on "also"': "198px",
  });

  placeAnchors(null, { start: 200, end: 800 });

  expect(cardTops()).toEqual({
    'Comment thread on "also"': "198px",
    'Comment thread on "far"': "394px",
  });
});

it("moves neither the cards above nor the pinned one when a card's measure replaces its estimate", () => {
  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  selectThread(NEAR.id);
  render(columnOf());
  expect(cardTops()).toEqual({
    'Comment thread on "near"': "94px",
    'Comment thread on "also"': "342px",
    'Comment thread on "far"': "446px",
  });

  resize(
    sizedTo({ 'Comment thread on "also"': 150 }).filter(({ target }) =>
      target.textContent.includes("also"),
    ),
  );

  expect(cardTops()).toEqual({
    'Comment thread on "near"': "94px",
    'Comment thread on "also"': "342px",
    'Comment thread on "far"': "500px",
  });
});

it("mounts no card before the reader has placed the passages", () => {
  const { result } = renderHook(() => useColumnGeometryActions());
  act(() => {
    result.current.forget(KEY);
  });
  render(columnOf());

  expect(cardTops()).toEqual({});
});

it("does not lay the cards out again when only the band moves", () => {
  placeAnchors(null, { start: 0, end: 300 });
  render(columnOf());
  const placements = layout.placements;

  placeAnchors(null, { start: 200, end: 800 });

  expect(layout.placements).toBe(placements);
  expect(cardTops()).toEqual({
    'Comment thread on "also"': "198px",
    'Comment thread on "far"': "394px",
  });
});
