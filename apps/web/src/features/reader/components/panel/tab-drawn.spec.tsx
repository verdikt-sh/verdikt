import { ORPCError } from "@orpc/client";
import type {
  DocumentBytes,
  DocumentKind,
  FileRead,
  MemberDocument,
  MemberDocumentCopyState,
  MemberTaskView,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { TabReader } from "~/features/reader/components/panel/tab-reader";
import type {
  ReaderLinks,
  ReaderSource,
} from "~/features/reader/lib/reader-document";
import { documentListQuery, memberTaskQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  readFile: vi.fn<(input: unknown) => Promise<FileRead>>(),
  readBytes: vi.fn<(input: unknown) => Promise<DocumentBytes>>(),
  readMemberDocument: vi.fn<(input: unknown) => Promise<FileRead>>(),
  readMemberBytes: vi.fn<(input: unknown) => Promise<DocumentBytes>>(),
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
      sharing: () => Promise.resolve({ items: [] }),
      list: () => new Promise(() => undefined),
      readFile: (input: unknown) => host.readFile(input),
      readBytes: (input: unknown) => host.readBytes(input),
    },
    team: {
      task: () => new Promise(() => undefined),
      documentPath: () => Promise.resolve({ path: null }),
      readDocument: (input: unknown) => host.readMemberDocument(input),
      readDocumentBytes: (input: unknown) => host.readMemberBytes(input),
    },
    sync: {
      status: () => new Promise(() => undefined),
      listUnsent: () => new Promise(() => undefined),
    },
    openIn: {
      list: () => Promise.resolve({ items: [], detected: true }),
      openFile: () => Promise.resolve({ name: "Preview" }),
    },
  };
  return {
    hostPlatform: "darwin",
    onShortcut: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
    documentFrameUrl: null,
  };
});

vi.mock("~/features/reader/components/pdf/pdf-engine", async () => {
  const { loadedCode } = await import("~/lib/loaded-code");
  const page = {
    width: 600,
    height: 800,
    draw: () => ({ done: Promise.resolve(), cancel: () => undefined }),
  };
  const file = {
    pageCount: 2,
    page: () => Promise.resolve(page),
    destroy: () => Promise.resolve(),
  };
  return {
    PDF_ENGINE: loadedCode(
      () => Promise.resolve({ open: () => Promise.resolve(file) }),
      "PDF reader",
    ),
  };
});

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => vi.fn(),
}));

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const MIB = 1024 * 1024;

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

const AWAY: MemberDocumentCopyState = {
  isAway: true,
  isLoading: false,
  keptUntil: null,
  isPinned: false,
};

class FakeIntersectionObserver {
  public observe(): void {
    return;
  }

  public unobserve(): void {
    return;
  }

  public disconnect(): void {
    return;
  }
}

function unreadable(size: number): FileRead {
  return {
    kind: "other",
    size,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content: null,
    fingerprint: null,
    tooLarge: false,
  };
}

function bytesOf(name: string, mediaType: string): DocumentBytes {
  return {
    file: new File(["drawn"], name, { type: mediaType }),
    mediaType,
    size: 5,
  };
}

function memberTab(path: string, kind: DocumentKind) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(
    memberTaskQuery(TASK_ID).queryKey,
    memberView(path, { kind, keeping: null }),
  );
  return tabOf(client, {
    path,
    source: { kind: "member", owner: { name: "Grace Hopper" } },
  });
}

function memberView(
  path: string,
  { kind, keeping }: Pick<MemberDocument, "kind" | "keeping">,
): MemberTaskView {
  return {
    task: {
      taskId: TASK_ID,
      title: "Their task",
      repoName: "verdikt",
      repoRemote: null,
      branch: null,
      createdAt: "2026-11-15T09:00:00.000Z",
      archivedAt: null,
    },
    member: { id: "grace", name: "Grace Hopper" },
    activity: null,
    documents: [
      {
        id: `id-${path}`,
        path,
        kind,
        size: 5,
        updatedAt: "2026-11-15T09:00:00.000Z",
        openComments: 0,
        title: path,
        excerpt: "",
        keeping,
      },
    ],
    next: 0,
  };
}

function taskTab(path: string, kind: DocumentKind) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(documentListQuery(TASK_ID).queryKey, {
    variantDocuments: [],
    documents: [
      {
        name: path,
        path,
        kind,
        title: path,
        excerpt: "",
        modifiedAt: "2026-11-15T09:00:00.000Z",
        initialPrompt: false,
        fingerprint: null,
      },
    ],
  });
  return tabOf(client, { path, source: { kind: "task" } });
}

function tabOf(
  client: QueryClient,
  { path, source }: { path: string; source: ReaderSource },
) {
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <TabReader
          document={null}
          taskId={TASK_ID}
          path={path}
          source={source}
          shown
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
      </TooltipProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: () => "blob:drawn",
      revokeObjectURL: () => undefined,
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  host.readFile.mockReset();
  host.readBytes.mockReset();
  host.readMemberDocument.mockReset();
  host.readMemberBytes.mockReset();
});

it("draws an image of the task in the page", async () => {
  host.readFile.mockResolvedValue(unreadable(5));
  host.readBytes.mockResolvedValue(bytesOf("shot.png", "image/png"));
  render(taskTab("shot.png", "image"));

  expect(await screen.findByRole("img", { name: "shot.png" })).toHaveAttribute(
    "src",
    "blob:drawn",
  );
  expect(host.readBytes).toHaveBeenCalledWith({
    taskId: TASK_ID,
    path: "shot.png",
  });
});

it("draws each page of a PDF of the task", async () => {
  host.readFile.mockResolvedValue(unreadable(5));
  host.readBytes.mockResolvedValue(bytesOf("spec.pdf", "application/pdf"));
  render(taskTab("spec.pdf", "pdf"));

  expect(
    await screen.findByRole("img", { name: "Page 1 of 2" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Page 2 of 2" })).toBeInTheDocument();
});

it("shows a card to open a file whose content is not text", async () => {
  host.readFile.mockResolvedValue(unreadable(2048));
  render(taskTab("archive.zip", "other-file"));

  expect(
    await screen.findByRole("button", { name: "Open" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Show in Finder" }),
  ).toBeInTheDocument();
  expect(host.readBytes).not.toHaveBeenCalled();
});

it("shows the card for an image the host finds too large to show", async () => {
  host.readFile.mockResolvedValue(unreadable(60 * MIB));
  host.readBytes.mockRejectedValue(new ORPCError("DOCUMENT.TOO_LARGE_TO_SHOW"));
  render(taskTab("huge.png", "image"));

  expect(
    await screen.findByRole("button", { name: "Open" }),
  ).toBeInTheDocument();
});

it("reads an other file whose content is text as code", async () => {
  const text = "first line\nsecond line\n";
  host.readFile.mockResolvedValue({
    kind: "text",
    size: text.length,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content: text,
    fingerprint: `notes.txt@${text.length}`,
    tooLarge: false,
  });
  render(taskTab("notes.txt", "other-file"));

  expect(
    await screen.findByRole("document", { name: "notes.txt, source" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Open" }),
  ).not.toBeInTheDocument();
  expect(host.readBytes).not.toHaveBeenCalled();
});

it("draws a member's image, read through the team", async () => {
  host.readMemberDocument.mockResolvedValue(unreadable(5));
  host.readMemberBytes.mockResolvedValue(bytesOf("diagram.png", "image/png"));
  render(memberTab("diagram.png", "image"));

  expect(
    await screen.findByRole("img", { name: "diagram.png" }),
  ).toHaveAttribute("src", "blob:drawn");
  expect(host.readMemberBytes).toHaveBeenCalledWith({
    taskId: TASK_ID,
    path: "diagram.png",
  });
  expect(host.readBytes).not.toHaveBeenCalled();
});

it("says at once that a member's document is downloading, then draws it", async () => {
  const read = Promise.withResolvers<FileRead>();
  const bytes = Promise.withResolvers<DocumentBytes>();
  host.readMemberDocument.mockReturnValue(read.promise);
  host.readMemberBytes.mockReturnValue(bytes.promise);
  const client = new QueryClient();
  client.setQueryData(
    memberTaskQuery(TASK_ID).queryKey,
    memberView("spec.pdf", { kind: "pdf", keeping: AWAY }),
  );
  render(
    tabOf(client, {
      path: "spec.pdf",
      source: { kind: "member", owner: { name: "Grace Hopper" } },
    }),
  );

  expect(screen.getByRole("status")).toHaveTextContent(/^Downloading from/u);
  read.resolve(unreadable(5));
  await vi.waitFor(() => {
    expect(host.readMemberBytes).toHaveBeenCalled();
  });
  expect(screen.getByRole("status")).toHaveTextContent(/^Downloading from/u);
  bytes.resolve(bytesOf("spec.pdf", "application/pdf"));
  expect(
    await screen.findByRole("img", { name: "Page 1 of 2" }),
  ).toBeInTheDocument();
});

it("opens a member's document by itself once it is here, though its read failed", async () => {
  host.readMemberDocument.mockRejectedValueOnce(
    new ORPCError("TEAM.DOCUMENT_UNAVAILABLE"),
  );
  host.readMemberDocument.mockResolvedValue(unreadable(5));
  host.readMemberBytes.mockResolvedValue(
    bytesOf("spec.pdf", "application/pdf"),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { queryKey } = memberTaskQuery(TASK_ID);
  client.setQueryData(
    queryKey,
    memberView("spec.pdf", { kind: "pdf", keeping: AWAY }),
  );
  render(
    tabOf(client, {
      path: "spec.pdf",
      source: { kind: "member", owner: { name: "Grace Hopper" } },
    }),
  );
  await screen.findByText("spec.pdf is on the server, which can't be reached");

  act(() => {
    client.setQueryData(
      queryKey,
      memberView("spec.pdf", {
        kind: "pdf",
        keeping: { ...AWAY, isAway: false },
      }),
    );
  });

  expect(
    await screen.findByRole("img", { name: "Page 1 of 2" }, { timeout: 4000 }),
  ).toBeInTheDocument();
});

it("shows a member's other file as a card with no action, the file not being in a folder of this device", async () => {
  host.readMemberDocument.mockResolvedValue(unreadable(2 * MIB));
  render(memberTab("export.zip", "other-file"));

  expect(await screen.findByText("2 MB")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Open" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Show in Finder" }),
  ).not.toBeInTheDocument();
  expect(host.readMemberBytes).not.toHaveBeenCalled();
});
