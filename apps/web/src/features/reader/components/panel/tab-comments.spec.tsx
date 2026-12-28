import type {
  CommentAnchor,
  CommentAuthor,
  CommentThread,
  CommentThreadList,
  FileRead,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useCommentThreads } from "~/api/comment.queries";
import { useCommentSurface } from "~/components/app-shell/comment-surface";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CommentField } from "~/features/comments/components/thread/comment-field";
import { CommentsSlotProvider } from "~/features/reader/components/panel/comments-slot";
import { TabReader } from "~/features/reader/components/panel/tab-reader";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";
import { useCommentDraft, useSelectedThread } from "~/hooks/use-comment-view";
import { commentThreadsQuery } from "~/lib/host-queries";
import {
  enterTask,
  readerKeyOf,
  rememberPanel,
  rememberThread,
} from "~/lib/task-panels";

type CreateInput = {
  id: string;
  anchor: CommentAnchor;
  comment: { body: string };
};

const host = vi.hoisted(() => ({
  readFile: vi.fn<(input: { path: string }) => Promise<FileRead>>(),
  listThreads: vi.fn<(input: unknown) => Promise<CommentThreadList>>(),
  author: vi.fn<() => Promise<CommentAuthor>>(),
  createThread: vi.fn<(input: CreateInput) => Promise<unknown>>(),
  resolve: vi.fn<(input: { threadId: string }) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { documentPath: () => Promise.resolve({ path: null }) },
    task: { list: () => new Promise(() => undefined) },
    server: { get: () => Promise.resolve({ connections: [] }) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
    },
    document: {
      sharing: () => Promise.resolve({ items: [] }),
      list: () => new Promise(() => undefined),
      readFile: (input: { path: string }) => host.readFile(input),
    },
    comment: {
      listUnread: () => new Promise(() => undefined),
      listThreads: (input: unknown) => host.listThreads(input),
      author: () => host.author(),
      countOpen: () => new Promise(() => undefined),
      createThread: (input: CreateInput) => host.createThread(input),
      resolve: (input: { threadId: string }) => host.resolve(input),
    },
    sync: {
      mode: () => Promise.resolve({ mode: "organisation" }),
      status: () => new Promise(() => undefined),
      listUnsent: () => new Promise(() => undefined),
    },
    openIn: {
      list: () => Promise.resolve({ items: [], detected: true }),
      openFile: () => Promise.resolve({ name: "Zed" }),
    },
  };
  return {
    hostPlatform: "darwin",
    onShortcut: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
    documentFrameUrl: null,
  };
});

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => vi.fn(),
}));

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const PLAN = "# Plan\n\nThe window is short.\n";

type Seen = { visible: number; row: boolean };

const OUTDATED: CommentThread = {
  id: "0190a4c0-0000-7000-8000-000000000072",
  taskId: TASK_ID,
  path: "plan.md",
  anchor: {
    unit: "block",
    exact: "a sentence now gone",
    prefix: null,
    suffix: null,
  },
  createdAt: "2026-11-20T10:00:00.000Z",
  resolvedAt: null,
  comments: [],
};

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

const painted = new Map<string, { ranges: readonly AbstractRange[] }>();

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public postMessage(request: EngineRequest): void {
    void this.handle(request).then((reply) => {
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public terminate(): void {
    return;
  }
}

class FakeHighlight {
  public priority = 0;
  public readonly ranges: readonly AbstractRange[];

  public constructor(...ranges: AbstractRange[]) {
    this.ranges = ranges;
  }
}

function fileOf(path: string): FileRead {
  const content = path.endsWith(".md") ? PLAN : "const x = 1;\n";
  return {
    kind: path.endsWith(".md") ? "markdown" : "text",
    size: content.length,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content,
    fingerprint: `${path}@${content.length}`,
    tooLarge: false,
  };
}

function SurfaceProbe() {
  const surface = useCommentSurface();
  const placed = surface?.placed?.size ?? 0;
  return (
    <output aria-label="Comment surface">
      {surface === null ? "none" : `${surface.key} · ${placed} placed`}
    </output>
  );
}

function SelectedProbe() {
  const selected = useSelectedThread(
    readerKeyOf({ taskId: TASK_ID, path: "plan.md" }),
  );
  return <output aria-label="Open thread">{selected ?? "none"}</output>;
}

function tabOf(
  path: string,
  {
    slot,
    shown = true,
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  }: { slot: React.ReactNode; shown?: boolean; client?: QueryClient },
) {
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <CommentsSlotProvider value={slot}>
          <TabReader
            document={null}
            taskId={TASK_ID}
            path={path}
            source={{ kind: "task" }}
            shown={shown}
            live
            focusOnShow={false}
            place={{ view: "rendered", lines: null, at: null }}
            links={LINKS}
            actions={{
              leaveOut: () => undefined,
              switchView: () => undefined,
              setView: () => undefined,
              clearLines: () => undefined,
              followAnchor: () => undefined,
              swap: () => undefined,
            }}
          />
        </CommentsSlotProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  painted.clear();
  host.author.mockReturnValue(new Promise(() => undefined));
  host.readFile.mockImplementation(({ path }) => Promise.resolve(fileOf(path)));
  host.listThreads.mockResolvedValue({
    threads: [
      {
        id: "0190a4c0-0000-7000-8000-000000000071",
        taskId: TASK_ID,
        path: "plan.md",
        anchor: {
          unit: "block",
          exact: "is short",
          prefix: null,
          suffix: null,
        },
        createdAt: "2026-11-20T10:00:00.000Z",
        resolvedAt: null,
        comments: [],
      },
    ],
  });
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("CSS", { highlights: painted });
  vi.stubGlobal("Highlight", FakeHighlight);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.index === undefined ? 800 : 20;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  host.readFile.mockReset();
  host.listThreads.mockReset();
  host.author.mockReset();
  host.createThread.mockReset();
  host.resolve.mockReset();
});

it("hands a Markdown tab's comments surface to the slot, with the threads it placed", async () => {
  render(tabOf("plan.md", { slot: <SurfaceProbe /> }));

  await waitFor(() => {
    expect(
      screen.getByRole("status", { name: "Comment surface" }),
    ).toHaveTextContent(`${TASK_ID} plan.md · 1 placed`);
  });
  expect(host.listThreads).toHaveBeenCalledWith({
    taskId: TASK_ID,
    path: "plan.md",
  });
  expect(painted.has("reader-comment")).toBe(true);
});

it("opens the comment thread the task remembers for the tab", async () => {
  const thread = "0190a4c0-0000-7000-8000-000000000071";
  enterTask(TASK_ID);
  rememberPanel(TASK_ID, { tabs: ["plan.md"], doc: "plan.md" });
  rememberThread(readerKeyOf({ taskId: TASK_ID, path: "plan.md" }), thread);

  render(tabOf("plan.md", { slot: <SelectedProbe /> }));

  expect(
    await screen.findByRole("status", { name: "Open thread" }),
  ).toHaveTextContent(thread);
});

it("reads no thread and renders no slot for a file that is not Markdown", async () => {
  render(tabOf("src/router.ts", { slot: <SurfaceProbe /> }));

  await screen.findByRole("document", { name: "router.ts, source" });
  expect(
    screen.queryByRole("status", { name: "Comment surface" }),
  ).not.toBeInTheDocument();
  expect(host.listThreads).not.toHaveBeenCalled();
});

it("reads no thread when the route gives no comments", async () => {
  render(tabOf("plan.md", { slot: null }));

  await screen.findByRole("heading", { name: "Plan" });
  expect(host.listThreads).not.toHaveBeenCalled();
  expect(painted.has("reader-comment")).toBe(false);
});

it("leaves Escape to a comment being written while the find bar is open", async () => {
  const onCancel = vi.fn();
  render(
    tabOf("plan.md", {
      slot: (
        <CommentField
          docKey="plan.md"
          field="reply"
          label="Reply"
          placeholder="Reply"
          submit="Send"
          onSubmit={() => undefined}
          onCancel={onCancel}
        />
      ),
    }),
  );
  await screen.findByRole("heading", { name: "Plan" });
  fireEvent.click(screen.getByRole("button", { name: "Find in document" }));
  const reply = screen.getByRole("textbox", { name: "Reply" });
  reply.focus();

  fireEvent.keyDown(reply, { key: "Escape" });

  expect(onCancel).toHaveBeenCalledOnce();
  expect(screen.getByRole("search")).toBeInTheDocument();
});

function DraftProbe() {
  const surface = useCommentSurface();
  const draft = useCommentDraft(surface?.key ?? "");
  return (
    <output aria-label="Draft">{draft?.anchor.exact ?? "no draft"}</output>
  );
}

function selectWindow(): void {
  const node = document
    .createTreeWalker(
      screen.getByText("The window is short."),
      NodeFilter.SHOW_TEXT,
    )
    .nextNode();
  if (!(node instanceof Text)) throw new Error("no text");
  act(() => {
    document.getSelection()?.setBaseAndExtent(node, 4, node, 10);
    document.dispatchEvent(new Event("selectionchange"));
  });
}

function frame(): Promise<void> {
  return act(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      }),
  );
}

function bubble(): HTMLElement | null {
  return screen.queryByRole("button", { name: "Comment" });
}

beforeEach(() => {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [new DOMRect(10, 20, 40, 16)],
  });
});

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
});

it("shows the Comment bubble 120 ms after a selection, and opens a draft from it", async () => {
  render(tabOf("delay.md", { slot: <DraftProbe /> }));
  await screen.findByText("The window is short.");

  selectWindow();
  await frame();
  expect(bubble()).not.toBeInTheDocument();

  fireEvent.mouseDown(await screen.findByRole("button", { name: "Comment" }));
  fireEvent.click(screen.getByRole("button", { name: "Comment" }));

  expect(screen.getByRole("status", { name: "Draft" })).toHaveTextContent(
    "window",
  );
  expect(document.getSelection()?.isCollapsed).toBe(true);
  await waitFor(() => {
    expect(bubble()).not.toBeInTheDocument();
  });

  selectWindow();
  await frame();
  fireEvent.mouseUp(document);
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
  expect(bubble()).not.toBeInTheDocument();
});

it("shows the Comment bubble at once on mouseup", async () => {
  render(tabOf("mouseup.md", { slot: <DraftProbe /> }));
  await screen.findByText("The window is short.");

  selectWindow();
  await frame();
  fireEvent.mouseUp(document);

  expect(bubble()).toBeInTheDocument();
});

it("shows no Comment bubble in a hidden tab", async () => {
  render(tabOf("hidden.md", { slot: <DraftProbe />, shown: false }));
  await screen.findByText("The window is short.");

  selectWindow();
  await frame();
  fireEvent.mouseUp(document);
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));

  expect(bubble()).not.toBeInTheDocument();
});

it("offers no Approve until the author is known", async () => {
  render(tabOf("no-author.md", { slot: <DraftProbe /> }));
  await screen.findByText("The window is short.");

  selectWindow();
  await frame();
  fireEvent.mouseUp(document);

  expect(bubble()).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Approve" }),
  ).not.toBeInTheDocument();
});

it("approves the selected passage as an open Looks good, without a draft", async () => {
  host.author.mockResolvedValue({
    id: "0190a4c0-0000-7000-8000-0000000000a1",
    name: "Ada",
  });
  host.createThread.mockResolvedValue({});
  render(tabOf("approve.md", { slot: <DraftProbe /> }));
  await screen.findByText("The window is short.");

  selectWindow();
  await frame();
  fireEvent.mouseUp(document);
  const approve = await screen.findByRole("button", { name: "Approve" });
  fireEvent.mouseDown(approve);
  fireEvent.click(approve);

  await waitFor(() => {
    expect(host.createThread).toHaveBeenCalledOnce();
  });
  const created = host.createThread.mock.calls[0]?.[0];
  expect(created?.comment.body).toBe("Looks good");
  expect(created?.anchor.exact).toBe("window");
  expect(host.resolve).not.toHaveBeenCalled();
  expect(screen.getByRole("status", { name: "Draft" })).toHaveTextContent(
    "no draft",
  );
  expect(document.getSelection()?.isCollapsed).toBe(true);
  expect(bubble()).not.toBeInTheDocument();
});

function outdatedRow(): Element | null {
  return document.querySelector(
    "[data-index] > div:not([data-block]) > [data-comment-host]",
  );
}

function OutdatedProbe({ seen }: { seen: Seen[] }) {
  const threads = useCommentThreads(TASK_ID, "plan.md");
  useLayoutEffect(() => {
    seen.push({ visible: threads.length, row: outdatedRow() !== null });
  });
  return null;
}

it("never keeps an outdated row for a thread the comments no longer show", async () => {
  host.listThreads.mockResolvedValue({ threads: [OUTDATED] });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seen: Seen[] = [];
  render(tabOf("plan.md", { slot: <OutdatedProbe seen={seen} />, client }));
  await waitFor(() => {
    expect(outdatedRow()).not.toBeNull();
  });

  act(() => {
    client.setQueryData(commentThreadsQuery(TASK_ID, "plan.md").queryKey, {
      threads: [{ ...OUTDATED, resolvedAt: "2026-11-20T11:00:00.000Z" }],
    });
  });

  await waitFor(() => {
    expect(outdatedRow()).toBeNull();
  });
  expect(seen.filter(({ visible, row }) => visible === 0 && row)).toEqual([]);
});

function EndProbe() {
  const end = useCommentSurface()?.end ?? null;
  return end === null ? null : createPortal(<p>The window moved away.</p>, end);
}

it("keeps the find indexes of the blocks with the outdated row at the end", async () => {
  host.listThreads.mockResolvedValue({ threads: [OUTDATED] });
  render(tabOf("plan.md", { slot: <EndProbe /> }));
  await screen.findByText("The window moved away.");

  fireEvent.click(screen.getByRole("button", { name: "Find in document" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Find in document" }), {
    target: { value: "window" },
  });

  await expect
    .poll(() => screen.getByRole("search").textContent)
    .toContain("1 of 1");
  await waitFor(() => {
    expect(painted.get("reader-find-current")?.ranges).toHaveLength(1);
  });
  const [current] = painted.get("reader-find-current")?.ranges ?? [];
  expect(current?.startContainer.textContent).toBe("The window is short.");
});
