import type { CommentThread, CommentThreadList, FileRead } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useCommentSurface } from "~/components/app-shell/comment-surface";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CommentsSlotProvider } from "~/features/reader/components/panel/comments-slot";
import { TabReader } from "~/features/reader/components/panel/tab-reader";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";
import { useCommentViewActions } from "~/hooks/use-comment-view";

const host = vi.hoisted(() => ({
  readFile: vi.fn<(input: { path: string }) => Promise<FileRead>>(),
  listThreads: vi.fn<(input: unknown) => Promise<CommentThreadList>>(),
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
      author: () => new Promise(() => undefined),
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

const KEY = `${TASK_ID}\nplan.md`;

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
  const under = surface?.under ?? null;
  const end = surface?.end ?? null;
  return (
    <>
      <output aria-label="Comment surface">
        {surface === null ? "none" : `${surface.view} · ${placed} placed`}
      </output>
      {under === null ? null : createPortal(<p>Thread card</p>, under)}
      {end === null ? null : createPortal(<p>Outdated cards</p>, end)}
    </>
  );
}

function tabOf(path: string) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TooltipProvider>
        <CommentsSlotProvider value={<SurfaceProbe />}>
          <TabReader
            document={null}
            taskId={TASK_ID}
            path={path}
            source={{ kind: "task" }}
            shown
            live
            focusOnShow={false}
            place={{ view: "source", lines: null, at: null }}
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

function threadOn(id: string, exact: string): CommentThread {
  return { ...OUTDATED, id, anchor: { ...OUTDATED.anchor, exact } };
}

beforeEach(() => {
  painted.clear();
  host.readFile.mockImplementation(({ path }) => Promise.resolve(fileOf(path)));
  host.listThreads.mockResolvedValue({
    threads: [
      threadOn("0190a4c0-0000-7000-8000-000000000071", "is short"),
      OUTDATED,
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
  const { result } = renderHook(() => useCommentViewActions());
  act(() => {
    result.current.select(KEY, null);
  });
  document.getSelection()?.removeAllRanges();
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  host.readFile.mockReset();
  host.listThreads.mockReset();
});

it("shows a commented Markdown file's counter and thread in its source, without rendering it", async () => {
  render(tabOf("plan.md"));

  const counter = await screen.findByRole("button", {
    name: "1 comment on line 3",
  });
  await waitFor(() => {
    expect(
      screen.getByRole("status", { name: "Comment surface" }),
    ).toHaveTextContent("source · 2 placed");
  });
  expect(
    screen.queryByRole("heading", { name: "Plan" }),
  ).not.toBeInTheDocument();
  expect(await screen.findByText("Outdated cards")).toBeInTheDocument();
  expect(screen.queryByText("Thread card")).not.toBeInTheDocument();

  fireEvent.click(counter);

  expect(await screen.findByText("Thread card")).toBeInTheDocument();
  expect(counter).toHaveAttribute("aria-expanded", "true");
});

it("shows no comment in the source of a file that is not Markdown", async () => {
  render(tabOf("src/router.ts"));

  await screen.findByRole("document", { name: "router.ts, source" });
  expect(
    screen.queryByRole("button", { name: /comment/ }),
  ).not.toBeInTheDocument();
  expect(host.listThreads).not.toHaveBeenCalled();
});

function paintedText(name: string): string[] {
  return (painted.get(name)?.ranges ?? []).map((range) => {
    const live = document.createRange();
    live.setStart(range.startContainer, range.startOffset);
    live.setEnd(range.endContainer, range.endOffset);
    return live.toString();
  });
}

it("paints the quote in its source line and offers no Comment bubble on a selection", async () => {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [new DOMRect(10, 20, 40, 16)],
  });
  render(tabOf("plan.md"));

  await screen.findByRole("button", { name: "1 comment on line 3" });
  await waitFor(() => {
    expect(paintedText("reader-comment")).toEqual(["is short"]);
  });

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
  await act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 200);
      }),
  );

  expect(
    screen.queryByRole("button", { name: "Comment" }),
  ).not.toBeInTheDocument();
});
