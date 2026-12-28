import type { FileRead } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { CommentsSlotProvider } from "~/features/reader/components/panel/comments-slot";
import { TabReader } from "~/features/reader/components/panel/tab-reader";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";

const host = vi.hoisted(() => ({
  readFile: vi.fn<(input: { path: string }) => Promise<FileRead>>(),
  pending: () => new Promise<never>(() => undefined),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const { pending } = host;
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
    comment: { listThreads: pending, author: pending, listUnread: pending },
    sync: { mode: pending, status: pending, listUnsent: pending },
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

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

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

function fileOf(kind: "markdown" | "html" | "text"): FileRead {
  const content = "# Plan\n\nThe window is short.\n";
  return {
    kind,
    size: content.length,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content,
    fingerprint: `${kind}@${content.length}`,
    tooLarge: false,
  };
}

function tabOf(path: string) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TooltipProvider>
        <CommentsSlotProvider value={<span />}>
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

beforeEach(() => {
  vi.stubGlobal("Worker", FakeWorker);
});

afterEach(() => {
  vi.unstubAllGlobals();
  host.readFile.mockReset();
});

it("gives a Markdown tab the Comments button in its header", async () => {
  host.readFile.mockResolvedValue(fileOf("markdown"));
  render(tabOf("plan.md"));

  await screen.findByRole("button", { name: "Find in document" });

  expect(screen.getByRole("button", { name: /^Comments/ })).toBeVisible();
});

it.each([
  ["page.html", "html"],
  ["src/router.ts", "text"],
  ["notes.md", "html"],
] as const)("gives %s, read as %s, no Comments button", async (path, kind) => {
  host.readFile.mockResolvedValue(fileOf(kind));
  render(tabOf(path));

  await screen.findByRole("button", { name: "Find in document" });

  expect(
    screen.queryByRole("button", { name: /^Comments/ }),
  ).not.toBeInTheDocument();
});
