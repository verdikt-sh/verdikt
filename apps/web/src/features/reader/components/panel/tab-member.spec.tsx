import { ORPCError } from "@orpc/client";
import type { FileRead } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { TabReader } from "~/features/reader/components/panel/tab-reader";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";

const host = vi.hoisted(() => ({
  readDocument: vi.fn<(input: unknown) => Promise<FileRead>>(),
  readFile: vi.fn<(input: unknown) => Promise<FileRead>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: { list: () => new Promise(() => undefined) },
    server: { get: () => Promise.resolve({ connections: [] }) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
    },
    document: {
      list: () => new Promise(() => undefined),
      readFile: (input: unknown) => host.readFile(input),
    },
    team: {
      documentPath: () => Promise.resolve({ path: null }),
      readDocument: (input: unknown) => host.readDocument(input),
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

const close = vi.fn<(path: string) => void>();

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

function planFile(): FileRead {
  return {
    kind: "markdown",
    size: PLAN.length,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content: PLAN,
    fingerprint: `plan.md@${PLAN.length}`,
    tooLarge: false,
  };
}

function binaryFile(): FileRead {
  return {
    kind: "other",
    size: 12,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content: null,
    fingerprint: null,
    tooLarge: false,
  };
}

function memberTab(path = "plan.md") {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <TooltipProvider>
        <TabReader
          taskId={TASK_ID}
          path={path}
          listing="worktree"
          source={{ kind: "member", owner: { name: "Léa Martin" } }}
          shown
          focusOnShow={false}
          place={{ view: "source", lines: null, at: null }}
          links={LINKS}
          actions={{
            close,
            move: () => undefined,
            toggleFullPage: () => undefined,
            showFullPage: () => undefined,
            setView: () => undefined,
            clearLines: () => undefined,
            followAnchor: () => undefined,
          }}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  host.readDocument.mockResolvedValue(planFile());
  vi.stubGlobal("Worker", FakeWorker);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  host.readDocument.mockReset();
  host.readFile.mockReset();
  close.mockReset();
});

it("reads a colleague's document from the team, says whose it is, and offers nothing to change it", async () => {
  render(memberTab());

  expect(
    await screen.findByRole("document", { name: "plan.md, source" }),
  ).toBeInTheDocument();
  expect(host.readDocument).toHaveBeenCalledWith({
    taskId: TASK_ID,
    path: "plan.md",
  });
  expect(host.readFile).not.toHaveBeenCalled();
  expect(
    screen.getByRole("img", { name: "From Léa's session · Read only" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Add to artifacts/u }),
  ).not.toBeInTheDocument();
});

it("says a colleague's document is not on this device yet when the server cannot give it", async () => {
  host.readDocument.mockRejectedValue(
    new ORPCError("TEAM.DOCUMENT_UNAVAILABLE"),
  );
  render(memberTab());

  expect(
    await screen.findByText("plan.md is not on this device yet"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "It comes from your organisation's server, which cannot be reached right now.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("keeps the generic failure for any other error on a colleague's document", async () => {
  host.readDocument.mockRejectedValue(new Error("boom"));
  render(memberTab());

  expect(
    await screen.findByText("Files could not be loaded."),
  ).toBeInTheDocument();
});

it("closes without a word the tab of a document gone from the colleague's task at its first read", async () => {
  host.readDocument.mockResolvedValue(null);
  render(memberTab());

  await vi.waitFor(() => {
    expect(close).toHaveBeenCalledWith("plan.md");
  });
  expect(
    screen.queryByText("plan.md is not in this task"),
  ).not.toBeInTheDocument();
});

it("offers no editor for a colleague's file it cannot show", async () => {
  host.readDocument.mockResolvedValue(binaryFile());
  render(memberTab("logo.bin"));

  expect(
    await screen.findByText("logo.bin cannot be shown here"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Open in/u }),
  ).not.toBeInTheDocument();
});
