import { ORPCError } from "@orpc/client";
import type { Document, DocumentList, DocumentOffer, Task } from "@repo/sdk";
import { DESKTOP_GLOBAL } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { Panel } from "~/features/reader/components/panel/panel";
import { documentListQuery, taskListQuery } from "~/lib/host-queries";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";

type PathInput = { taskId: string; path: string };

const host = vi.hoisted(() => ({
  documents: vi.fn<(input: unknown) => Promise<DocumentList>>(),
  add: vi.fn<(input: PathInput) => Promise<null>>(),
  removeAdded: vi.fn<(input: PathInput) => Promise<null>>(),
  dismissOffer: vi.fn<(input: PathInput) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    comment: { listUnread: () => new Promise(() => undefined) },
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
    },
    document: {
      list: (input: unknown) => host.documents(input),
      watchList: () => new Promise(() => undefined),
      add: (input: PathInput) => host.add(input),
      removeAdded: (input: PathInput) => host.removeAdded(input),
      dismissOffer: (input: PathInput) => host.dismissOffer(input),
      listFiles: () =>
        Promise.resolve({ files: ["README.md"], truncated: false, next: 1 }),
      watchFiles: () => new Promise(() => undefined),
    },
    openIn: {
      list: () =>
        Promise.resolve({
          items: [{ id: "zed", kind: "editor", name: "Zed", hidden: false }],
          detected: true,
        }),
      openFile: () => Promise.resolve({ name: "Zed" }),
    },
  };
  return {
    hostPlatform: "darwin",
    onShortcut: () => () => undefined,
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const WORKTREE = "/Users/someone/worktrees/fix-the-login";
const FOLDER = ".verdikt/tasks/fix-the-login";
const OFFERED = "docs/rate-limits.md";
const OFFERS = "Written outside the task folder";
const MINUTE = 60_000;

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: "alex/fix-the-login",
  worktree: { status: "ready", path: WORKTREE, failure: null },
  state: "on",
};

let DOCUMENTS: Document[] = [];

let OFFER: DocumentOffer = { path: OFFERED, modifiedAt: "" };

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE).toISOString();
}

function document(name: string, modifiedAt: string): Document {
  return {
    name,
    path: `${FOLDER}/${name}`,
    kind: "markdown",
    title: name,
    excerpt: "",
    modifiedAt,
    addedAt: null,
    initialPrompt: name === "task.md",
  };
}

function openPanel(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, { tasks: [TASK] });
  queryClient.setQueryDefaults(["document"], { staleTime: Infinity });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <PanelSlotProvider>
          <PanelSlot />
          <Outlet />
        </PanelSlotProvider>
        <ToasterMount />
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    validateSearch: validatePanelSearch,
    search: { middlewares: panelSearchMiddlewares },
    component: () => <Panel />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/work",
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/work`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return queryClient;
}

function cached(queryClient: QueryClient): DocumentList {
  const key = documentListQuery(TASK_ID).queryKey;
  return queryClient.getQueryData(key) ?? { documents: [], offers: [] };
}

function card(path = OFFERED): Promise<HTMLElement> {
  return screen.findByRole("listitem", { name: path });
}

function toastFor(text: string): HTMLElement {
  const item = screen
    .getAllByRole("listitem")
    .find(
      (listItem) =>
        listItem.hasAttribute("data-sonner-toast") &&
        listItem.textContent.includes(text),
    );
  if (item === undefined) throw new Error(`no toast for ${text}`);
  return item;
}

function bridged(pathByName: Record<string, string | null>): void {
  Reflect.set(window, DESKTOP_GLOBAL, {
    platform: "darwin",
    versions: { electron: "0", chrome: "0", node: "0" },
    pathOfFile: (file: File) => pathByName[file.name] ?? null,
  });
}

async function drop(names: string[]): Promise<void> {
  const list = await screen.findByRole("list", { name: "Artifacts" });
  const files = names.map((name) => new File(["x"], name));
  const dataTransfer = { types: ["Files"], files, dropEffect: "none" };
  fireEvent.dragEnter(list, { dataTransfer });
  expect(screen.getByText("Drop to add to artifacts")).toBeInTheDocument();
  fireEvent.drop(list, { dataTransfer });
}

beforeEach(() => {
  DOCUMENTS = [document("task.md", ago(125)), document("plan.md", ago(31))];
  OFFER = { path: OFFERED, modifiedAt: ago(2) };
  host.documents.mockReset();
  host.documents.mockResolvedValue({ documents: DOCUMENTS, offers: [OFFER] });
  host.add.mockReset();
  host.add.mockResolvedValue(null);
  host.removeAdded.mockReset();
  host.removeAdded.mockResolvedValue(null);
  host.dismissOffer.mockReset();
  host.dismissOffer.mockResolvedValue(null);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  Reflect.deleteProperty(window, DESKTOP_GLOBAL);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the offers", () => {
  it("adds an offered file from its card: the card leaves, the file is listed at once, and Undo gives the card back at once", async () => {
    const queryClient = openPanel();
    const offered = await card();
    host.documents.mockReturnValue(new Promise(() => undefined));

    fireEvent.click(
      within(offered).getByRole("button", { name: "Add to artifacts" }),
    );

    expect(
      await screen.findByText(`${OFFERED} stays where it is`),
    ).toBeInTheDocument();
    expect(host.add).toHaveBeenCalledWith({ taskId: TASK_ID, path: OFFERED });
    expect(screen.queryByText(OFFERS)).not.toBeInTheDocument();
    expect(
      cached(queryClient).documents.map((listed) => listed.path),
    ).toContain(OFFERED);

    fireEvent.click(
      within(toastFor("stays where it is")).getByRole("button", {
        name: "Undo",
      }),
    );

    expect(await card()).toBeInTheDocument();
    expect(cached(queryClient).offers).toEqual([OFFER]);
    await vi.waitFor(() => {
      expect(host.removeAdded).toHaveBeenCalledWith({
        taskId: TASK_ID,
        path: OFFERED,
      });
    });
  });

  it("dismisses an offer at once", async () => {
    const queryClient = openPanel();
    const offered = await card();
    host.documents.mockReturnValue(new Promise(() => undefined));

    fireEvent.click(within(offered).getByRole("button", { name: "Dismiss" }));

    await vi.waitFor(() => {
      expect(screen.queryByText(OFFERS)).not.toBeInTheDocument();
    });
    expect(cached(queryClient).offers).toEqual([]);
    expect(host.dismissOffer).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: OFFERED,
    });
  });

  it("gives an offer back when the host refuses to dismiss it, and says so", async () => {
    host.dismissOffer.mockRejectedValue(new Error("gone"));
    openPanel();

    fireEvent.click(
      within(await card()).getByRole("button", { name: "Dismiss" }),
    );

    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    expect(await card()).toBeInTheDocument();
  });
});

describe("a drop on the list", () => {
  beforeEach(() => {
    host.documents.mockResolvedValue({ documents: DOCUMENTS, offers: [] });
  });

  it("adds a document of the worktree by its path in the worktree", async () => {
    bridged({ "notes.md": `${WORKTREE}/docs/notes.md` });
    openPanel();

    await drop(["notes.md"]);

    expect(
      await screen.findByText("docs/notes.md stays where it is"),
    ).toBeInTheDocument();
    expect(host.add).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: "docs/notes.md",
    });
    expect(
      screen.queryByText("Drop to add to artifacts"),
    ).not.toBeInTheDocument();
  });

  it("refuses a drop with no Markdown nor HTML file", async () => {
    bridged({ "shot.png": `${WORKTREE}/shot.png` });
    openPanel();

    await drop(["shot.png"]);

    expect(
      await screen.findByText("Only .md and .html files can be artifacts"),
    ).toBeInTheDocument();
    expect(host.add).not.toHaveBeenCalled();
  });

  it("names a dropped document that is not in the worktree", async () => {
    bridged({ "notes.md": "/Users/someone/Desktop/notes.md" });
    openPanel();

    await drop(["notes.md"]);

    expect(
      await screen.findByText("notes.md is not in this task"),
    ).toBeInTheDocument();
    expect(host.add).not.toHaveBeenCalled();
  });

  it("does nothing for a document the list already shows", async () => {
    bridged({ "plan.md": `${WORKTREE}/${FOLDER}/plan.md` });
    openPanel();
    await screen.findByText("plan.md");

    await drop(["plan.md"]);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(host.add).not.toHaveBeenCalled();
    expect(screen.queryByText(/stays where it is/)).not.toBeInTheDocument();
  });

  it("takes a dropped file back out of the list when the host refuses it, and says why", async () => {
    host.add.mockRejectedValue(new ORPCError("DOCUMENT.NOT_IN_TASK"));
    bridged({ "notes.md": `${WORKTREE}/docs/notes.md` });
    const queryClient = openPanel();

    await drop(["notes.md"]);

    expect(
      await screen.findByText("notes.md is not in this task"),
    ).toBeInTheDocument();
    expect(
      cached(queryClient).documents.map((listed) => listed.path),
    ).not.toContain("docs/notes.md");
  });
});
