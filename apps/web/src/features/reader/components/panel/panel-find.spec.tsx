import type { FileRead, Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { Panel } from "~/features/reader/components/panel/panel";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import { taskListQuery } from "~/lib/host-queries";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";

type ReadInput = { taskId: string; path: string };

type Fired = { id: string; index: number };

const host = vi.hoisted(() => ({
  shortcuts: new Set<(fired: Fired) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    comment: { listUnread: () => new Promise(() => undefined) },
    team: { documentPath: () => Promise.resolve({ path: null }) },
    server: { get: () => Promise.resolve({ connections: [] }) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: null }),
    },
    task: {
      list: () => new Promise(() => undefined),
      create: () => new Promise(() => undefined),
    },
    document: {
      list: () => Promise.resolve({ documents: [], offers: [] }),
      watchList: () => new Promise(() => undefined),
      readFile: ({ path }: ReadInput) => Promise.resolve(fileRead(path)),
      listFiles: () =>
        Promise.resolve({ files: [], truncated: false, next: 1 }),
      watchFiles: () => new Promise(() => undefined),
      checkPaths: ({ paths }: { paths: string[] }) =>
        Promise.resolve({
          paths: paths.map((path) => ({ path, kind: null })),
        }),
    },
    openIn: {
      list: () => Promise.resolve({ items: [], detected: true }),
      openFile: () => Promise.resolve({ name: "Zed" }),
    },
  };
  return {
    hostPlatform: "darwin",
    documentFrameUrl: "verdikt-document://frame/",
    onShortcut: (listener: (fired: Fired) => void) => {
      host.shortcuts.add(listener);
      return () => {
        host.shortcuts.delete(listener);
      };
    },
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const PLAN_PATH = ".verdikt/tasks/fix-the-login/plan.md";
const CODE_PATH = "src/api/router.ts";

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
  orgId: null,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: "alex/fix-the-login",
  worktree: {
    status: "ready",
    path: "/Users/someone/worktrees/fix-the-login",
    failure: null,
  },
  state: "on",
};

const FILES: Record<string, string> = {
  [PLAN_PATH]:
    "# The plan\n\nReproduce it first. Then reproduce it on Safari.\n\n```ts\nconst reproduce = 1;\n```\n",
  [CODE_PATH]: "const a = 1;\nconst b = a + 1;\nconst c = b;\n",
};

function fileRead(path: string): FileRead {
  const content = FILES[path];
  if (content === undefined) return null;
  return {
    kind: path.endsWith(".md") ? "markdown" : "text",
    size: content.length,
    modifiedAt: "2026-11-15T09:00:00.000Z",
    content,
    fingerprint: `${path}@${content.length}`,
    tooLarge: false,
  };
}

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public postMessage(request: EngineRequest): void {
    void this.handle(request).then((reply) =>
      this.dispatchEvent(new MessageEvent("message", { data: reply.response })),
    );
  }

  public terminate(): void {}
}

function openPanel(path: string, view: "source" | "rendered" = "rendered") {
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
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    validateSearch: validatePanelSearch,
    search: { middlewares: panelSearchMiddlewares },
    component: () => (
      <>
        <Panel />
        <Outlet />
      </>
    ),
  });
  const search = new URLSearchParams({
    tabs: JSON.stringify([path]),
    doc: path,
    ...(view === "source" ? { dv: "source" } : {}),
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
      initialEntries: [`/tasks/${TASK_ID}/work?${search.toString()}`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function press(id: string): void {
  act(() => {
    for (const listener of host.shortcuts) listener({ id, index: 0 });
  });
}

function field(): HTMLInputElement {
  const input = screen.getByRole("textbox", { name: "Find in document" });
  if (!(input instanceof HTMLInputElement)) throw new Error("not an input");
  return input;
}

function typeInto(text: string): void {
  fireEvent.change(field(), { target: { value: text } });
}

function counterText(): string {
  return screen.getByRole("search").textContent;
}

beforeAll(async () => {
  await import("~/features/reader/components/panel/tab-reader");
}, 60_000);

beforeEach(() => {
  host.shortcuts.clear();
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(620);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Find in the reader", () => {
  it("opens the bar on the shortcut with the field focused, and counts the document", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    expect(screen.queryByRole("search")).not.toBeInTheDocument();

    press("find");

    expect(field()).toHaveFocus();
    typeInto("reproduce");
    await expect.poll(counterText).toContain("1 of 3");
  });

  it("goes to the next match on Enter, to the previous on Shift+Enter, and wraps", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    press("find");
    typeInto("reproduce");
    await expect.poll(counterText).toContain("1 of 3");

    fireEvent.keyDown(field(), { key: "Enter" });
    await expect.poll(counterText).toContain("2 of 3");
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true });
    await expect.poll(counterText).toContain("1 of 3");
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true });
    await expect.poll(counterText).toContain("3 of 3");
    fireEvent.keyDown(field(), { key: "Enter" });
    await expect.poll(counterText).toContain("1 of 3");
  });

  it("says No results, and says nothing for an empty query", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    press("find");

    typeInto("nowhere");
    await expect.poll(counterText).toContain("No results");
    typeInto("");
    await expect.poll(counterText).not.toContain("of");
    expect(screen.getByRole("search")).not.toHaveTextContent("No results");
  });

  it("closes on Escape from the field, keeping the document", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    press("find");

    const notPrevented = fireEvent.keyDown(field(), { key: "Escape" });

    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(notPrevented).toBe(false);
    expect(
      screen.getByRole("heading", { level: 1, name: "The plan" }),
    ).toBeInTheDocument();
  });

  it("closes on Escape from the document and the header too, and gives the focus back to the document", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    const reader = screen.getByRole("document");
    const button = screen.getByRole("button", { name: "Find in document" });

    press("find");
    reader.focus();
    const notPrevented = fireEvent.keyDown(reader, { key: "Escape" });

    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(notPrevented).toBe(false);
    expect(reader).toHaveFocus();

    press("find");
    button.focus();
    fireEvent.keyDown(button, { key: "Escape" });

    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(reader).toHaveFocus();
  });

  it("leaves Escape to whatever took it first while the bar is open", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    const reader = screen.getByRole("document");
    press("find");
    reader.addEventListener("keydown", (event) => {
      event.preventDefault();
    });

    fireEvent.keyDown(reader, { key: "Escape" });

    expect(screen.getByRole("search")).toBeInTheDocument();
  });

  it("opens and closes from the header button, and selects the field again on a second shortcut", async () => {
    openPanel(PLAN_PATH);
    await screen.findByRole("heading", { level: 1, name: "The plan" });
    const button = screen.getByRole("button", { name: "Find in document" });
    expect(button).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-pressed", "true");
    typeInto("plan");
    field().blur();
    press("find");

    expect(field()).toHaveFocus();
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe(4);
    fireEvent.click(button);
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
  });

  it("searches the source view line by line", async () => {
    openPanel(PLAN_PATH, "source");
    await screen.findByRole("document", { name: "plan.md, source" });
    press("find");
    typeInto("reproduce");
    await expect.poll(counterText).toContain("1 of 3");
  });

  it("searches a code file", async () => {
    openPanel(CODE_PATH);
    await screen.findByRole("document", { name: "router.ts, source" });
    press("find");
    typeInto("const");
    await expect.poll(counterText).toContain("1 of 3");
    typeInto("a");
    await expect.poll(counterText).toContain("1 of 2");
  });
});
