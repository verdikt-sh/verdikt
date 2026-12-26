import type { Document, FileKind, OpenInList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useReaderLinks } from "~/features/reader/hooks/use-reader-links";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";

const FOLDER = ".verdikt/tasks/fix-the-login";

type CheckInput = { taskId: string; paths: string[] };

const WORKTREE_KINDS: Record<string, FileKind> = {
  "plan.md": "markdown",
  "src/api/router.ts": "text",
  "src/ui/logo.png": "other",
  [`${FOLDER}/shot.png`]: "other",
};

let links: ReaderLinks | null = null;

const host = vi.hoisted(() => ({
  openFile: vi.fn<(input: unknown) => Promise<{ name: string }>>(),
  openIn: vi.fn<() => Promise<OpenInList>>(),
  checkPaths: vi.fn<(input: CheckInput) => Promise<unknown>>(),
}));

vi.mock("~/lib/notify", () => ({ notify: () => undefined }));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    document: { checkPaths: (input: CheckInput) => host.checkPaths(input) },
    openIn: {
      list: () => host.openIn(),
      openFile: (input: unknown) => host.openFile(input),
    },
  };
  return {
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
function document(name: string): Document {
  return {
    name,
    path: `${FOLDER}/${name}`,
    kind: "markdown",
    title: name,
    excerpt: "",
    modifiedAt: "2026-11-15T09:00:00.000Z",
    initialPrompt: false,
    fingerprint: null,
  };
}

const DOCUMENTS = [
  document("plan.md"),
  document("notes.md"),
  { ...document("shot.png"), kind: "image" as const },
];

function Reader() {
  links = useReaderLinks({
    taskId: TASK_ID,
    documents: DOCUMENTS,
  });
  return <p>{links.editorName}</p>;
}

function current(): ReaderLinks {
  if (links === null) throw new Error("the reader is not mounted");
  return links;
}

async function mount() {
  const router = createRouter({
    routeTree: createRootRoute({ component: Reader }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText("Zed");
  return router;
}

beforeEach(() => {
  links = null;
  host.openFile.mockReset();
  host.openFile.mockResolvedValue({ name: "Zed" });
  host.openIn.mockResolvedValue({
    items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
    detected: true,
  });
  host.checkPaths.mockImplementation(({ paths }) =>
    Promise.resolve({
      paths: paths.map((path) => ({
        path,
        kind: WORKTREE_KINDS[path] ?? null,
      })),
    }),
  );
});

it("resolves a path of the worktree before a document of the task, and leaves a missing path alone", async () => {
  await mount();

  const resolved = await current().resolvePaths([
    "plan.md",
    "notes.md",
    "src/api/router.ts",
    "src/ui/logo.png",
    "src/gone.ts",
  ]);

  expect([...resolved]).toEqual([
    ["plan.md", { path: "plan.md", target: "tab" }],
    ["notes.md", { path: `${FOLDER}/notes.md`, target: "tab" }],
    ["src/api/router.ts", { path: "src/api/router.ts", target: "tab" }],
    ["src/ui/logo.png", { path: "src/ui/logo.png", target: "editor" }],
  ]);
});

it("opens an image of the task folder in the reader, though the host cannot show it as text", async () => {
  await mount();

  const resolved = await current().resolvePaths([
    "shot.png",
    `${FOLDER}/shot.png`,
  ]);

  expect([...resolved]).toEqual([
    ["shot.png", { path: `${FOLDER}/shot.png`, target: "tab" }],
    [`${FOLDER}/shot.png`, { path: `${FOLDER}/shot.png`, target: "tab" }],
  ]);
});

it("opens a document of the task by its path in the task folder, with its lines", async () => {
  const router = await mount();
  const resolved = await current().resolvePaths(["notes.md", "plan.md"]);
  const notes = resolved.get("notes.md");
  const plan = resolved.get("plan.md");
  if (notes === undefined || plan === undefined) throw new Error("unresolved");

  current().onOpenPath(notes, { from: 12, to: 30 });
  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${FOLDER}/notes.md`,
      lines: "12-30",
    });
  });

  current().onOpenPath(plan, null);
  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({ doc: "plan.md" });
  });
});

it("sends a file the host cannot show to the editor", async () => {
  await mount();
  current().onOpenPath({ path: "src/ui/logo.png", target: "editor" }, null);

  await vi.waitFor(() => {
    expect(host.openFile).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: "src/ui/logo.png",
      with: null,
    });
  });
});

it("opens the real path of an entry another reader resolved, without asking the host again", async () => {
  const router = await mount();

  current().onOpenPath(
    { path: `${FOLDER}/notes.md`, target: "tab" },
    { from: 3, to: 3 },
  );

  await vi.waitFor(() => {
    expect(router.state.location.search).toMatchObject({
      doc: `${FOLDER}/notes.md`,
      lines: "3",
    });
  });
  expect(host.checkPaths).not.toHaveBeenCalled();
});
