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
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { CommentsSlotProvider } from "~/features/reader/components/panel/comments-slot";
import { Panel } from "~/features/reader/components/panel/panel";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import { taskListQuery } from "~/lib/host-queries";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";

type ReadInput = { taskId: string; path: string };

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { documentPath: () => Promise.resolve({ path: null }) },
    server: { get: () => Promise.resolve({ connection: null }) },
    task: { list: pending, create: pending },
    document: {
      list: () => Promise.resolve({ documents: [], offers: [] }),
      watchList: pending,
      readFile: ({ path }: ReadInput) => Promise.resolve(fileRead(path)),
      listFiles: () =>
        Promise.resolve({ files: [], truncated: false, next: 1 }),
      watchFiles: pending,
      checkPaths: ({ paths }: { paths: string[] }) =>
        Promise.resolve({
          paths: paths.map((path) => ({ path, kind: null })),
        }),
    },
    comment: {
      listThreads: () => Promise.resolve({ threads: [] }),
      author: pending,
    },
    sync: { mode: pending },
    openIn: {
      list: () => Promise.resolve({ items: [], detected: true }),
      openFile: () => Promise.resolve({ name: "Zed" }),
    },
  };
  return {
    hostPlatform: "darwin",
    documentFrameUrl: "verdikt-document://frame/",
    onShortcut: () => () => undefined,
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const PLAN_PATH = ".verdikt/tasks/fix-the-login/plan.md";
const NOTES_PATH = ".verdikt/tasks/fix-the-login/notes.md";

const TASK: Task = {
  id: TASK_ID,
  title: "Fix the login",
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

function pending(): Promise<never> {
  return new Promise(() => undefined);
}

function fileRead(path: string): FileRead {
  const content = `# ${path}\n\nReproduce it first.\n`;
  return {
    kind: "markdown",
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

function openPanel(extra: Record<string, string> = {}) {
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
      <CommentsSlotProvider value={<span />}>
        <Panel />
        <Outlet />
      </CommentsSlotProvider>
    ),
  });
  const work = createRoute({
    getParentRoute: () => app,
    path: "/tasks/$taskId/work",
  });
  const search = new URLSearchParams({
    tabs: JSON.stringify([PLAN_PATH, NOTES_PATH]),
    doc: PLAN_PATH,
    ...extra,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([app.addChildren([work])]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/work?${search.toString()}`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeAll(async () => {
  await import("~/features/reader/components/panel/tab-reader");
}, 60_000);

beforeEach(() => {
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("writes the column into the address when the button is pressed, and takes it out on the second press", async () => {
  const router = openPanel();
  const button = await screen.findByRole("button", { name: "Comment column" });
  expect(button).toHaveAttribute("aria-pressed", "false");

  fireEvent.click(button);

  await waitFor(() => {
    expect(router.state.location.search).toMatchObject({ cc: 1 });
  });
  expect(
    screen.getByRole("button", { name: "Comment column" }),
  ).toHaveAttribute("aria-pressed", "true");

  fireEvent.click(screen.getByRole("button", { name: "Comment column" }));

  await waitFor(() => {
    expect(router.state.location.search).not.toHaveProperty("cc");
  });
});

it("keeps the column when another document opens", async () => {
  const router = openPanel({ cc: "1" });
  await screen.findByRole("button", { name: "Comment column" });

  await act(async () => {
    await router.navigate({
      to: "/tasks/$taskId/work",
      params: { taskId: TASK_ID },
      search: { tabs: [PLAN_PATH, NOTES_PATH], doc: NOTES_PATH },
    });
  });

  expect(router.state.location.search).toMatchObject({
    doc: NOTES_PATH,
    cc: 1,
  });
  expect(
    await screen.findByRole("button", { name: "Comment column" }),
  ).toHaveAttribute("aria-pressed", "true");
});
