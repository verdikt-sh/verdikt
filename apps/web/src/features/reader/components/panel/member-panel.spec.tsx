import type { FileRead, MemberDocument, MemberTaskView, Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { preferencesShowing } from "~/__tests__/server-state";
import {
  PanelSlot,
  PanelSlotProvider,
} from "~/components/app-shell/panel-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { createEngineHandler } from "~/features/reader/lib/engine/engine-handler";
import type { EngineRequest } from "~/features/reader/lib/engine/engine-protocol";
import { ReaderPanelContainer } from "~/features/reader/reader-panel.container";
import {
  memberTaskQuery,
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";
import {
  panelSearchMiddlewares,
  validatePanelSearch,
} from "~/lib/panel-search";

type ReadInput = { taskId: string; path: string };

const host = vi.hoisted(() => ({
  readDocument: vi.fn<(input: ReadInput) => Promise<FileRead>>(),
  readFile: vi.fn<(input: ReadInput) => Promise<FileRead>>(),
  task: vi.fn<() => Promise<unknown>>(),
  watchTask: vi.fn<() => Promise<never>>(),
  incompatibility: null as unknown,
  files: {} as Record<string, string>,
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
      list: () => new Promise(() => undefined),
      watchList: () => new Promise(() => undefined),
      readFile: (input: ReadInput) => host.readFile(input),
      listFiles: () => new Promise(() => undefined),
      watchFiles: () => new Promise(() => undefined),
    },
    server: { get: () => Promise.resolve(serverState()) },
    preference: {
      get: () => Promise.resolve({ currentOrganisation: NORTHWIND }),
    },
    sync: { mode: () => Promise.resolve({ mode: "organisation" }) },
    team: {
      documentPath: () => Promise.resolve({ path: null }),
      task: () => host.task(),
      watchTask: () => host.watchTask(),
      readDocument: (input: ReadInput) => host.readDocument(input),
    },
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

const MEMBER_TASK_ID = "0190a4c0-0000-7000-8000-000000000042";
const MY_TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const UPDATED = "2026-11-24T10:00:00.000Z";

const MY_TASK: Task = {
  id: MY_TASK_ID,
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

const PICKED_UP_TASK: Task = {
  ...MY_TASK,
  id: MEMBER_TASK_ID,
  title: "SSO for the console",
  pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
  branch: "me/sso-for-the-console",
};

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

let router: ReturnType<typeof createRouter>;
let queryClient: QueryClient;
let closePanel: () => void = () => undefined;

function serverState() {
  return {
    connections: [
      {
        orgId: NORTHWIND,
        organisation: { name: "Northwind" },
        server: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
        },
        incompatibility: host.incompatibility,
      },
    ],
    shown: NORTHWIND,
  };
}

class FakeWorker extends EventTarget {
  private readonly handle = createEngineHandler();

  public postMessage(request: EngineRequest): void {
    void this.handle(request).then((reply) => {
      this.dispatchEvent(new MessageEvent("message", { data: reply.response }));
    });
  }

  public terminate(): void {}
}

function memberDocument(
  path: string,
  fields: Partial<MemberDocument> = {},
): MemberDocument {
  return {
    id: `id-${path}`,
    path,
    size: 100,
    updatedAt: UPDATED,
    openComments: 0,
    title: null,
    excerpt: null,
    ...fields,
  };
}

function view(documents: MemberDocument[]): NonNullable<MemberTaskView> {
  return {
    task: {
      taskId: MEMBER_TASK_ID,
      title: "SSO for the console",
      repoName: "platform",
      repoRemote: null,
      branch: "lea/sso-for-the-console",
      createdAt: "2026-11-20T10:00:00.000Z",
      archivedAt: null,
    },
    member: { id: "lea", name: "Léa Moreau" },
    documents,
    next: 3,
  };
}

const VIEW = view([
  memberDocument("task.md", { updatedAt: "2026-11-20T10:00:00.000Z" }),
  memberDocument("plan.md"),
  memberDocument("research.md"),
]);

function fileRead(path: string): FileRead {
  const content = host.files[path];
  if (content === undefined) return null;
  return {
    kind: "markdown",
    size: content.length,
    modifiedAt: "2026-11-24T09:00:00.000Z",
    content,
    fingerprint: `${path}@${content.length}`,
    tooLarge: false,
  };
}

function search(values: Record<string, unknown>): string {
  return Object.entries(values)
    .map(
      ([key, value]) =>
        `${key}=${encodeURIComponent(typeof value === "string" ? value : JSON.stringify(value))}`,
    )
    .join("&");
}

function openPanel(
  path: string,
  shown: NonNullable<MemberTaskView> | null = VIEW,
) {
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [MY_TASK, PICKED_UP_TASK],
  });
  queryClient.setQueryData(serverQuery().queryKey, serverState() as never);
  queryClient.setQueryData(
    preferencesQuery().queryKey,
    preferencesShowing(NORTHWIND),
  );
  if (shown !== null) {
    queryClient.setQueryData(memberTaskQuery(MEMBER_TASK_ID).queryKey, shown);
  }
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <PanelSlotProvider>
          <div role="toolbar" aria-label="Panel row">
            <PanelSlot />
          </div>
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
        <ReaderPanelContainer />
        <Outlet />
      </>
    ),
  });
  router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/work",
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/board/tasks/$taskId",
          staticData: { rightPanel: false, memberTask: true },
        }),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  closePanel = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  ).unmount;
}

function onMemberTask(query = ""): string {
  return `/board/tasks/${MEMBER_TASK_ID}${query === "" ? "" : `?${query}`}`;
}

function onPickedUpTask(query = ""): string {
  return `/tasks/${MEMBER_TASK_ID}/work${query === "" ? "" : `?${query}`}`;
}

function row(): HTMLElement {
  return screen.getByRole("toolbar", { name: "Panel row" });
}

beforeAll(async () => {
  await import("~/features/reader/components/panel/tab-reader");
  await import("~/features/reader/components/panel/member-panel");
  await import("~/features/reader/components/panel/panel");
}, 60_000);

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  host.files = {
    "plan.md": "# The plan\n\nShip SSO.\n",
    "research.md": "# Research\n\nSAML or OIDC.\n",
  };
  host.readDocument.mockReset();
  host.readDocument.mockImplementation(({ path }) =>
    Promise.resolve(fileRead(path)),
  );
  host.readFile.mockReset();
  host.task.mockReset();
  host.task.mockReturnValue(new Promise(() => undefined));
  host.watchTask.mockReset();
  host.watchTask.mockReturnValue(new Promise(() => undefined));
  host.incompatibility = null;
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

it("reads the tabs of a colleague's task from the URL, from the team, read only", async () => {
  openPanel(onMemberTask(search({ tabs: ["plan.md"], doc: "plan.md" })));

  const tabs = await screen.findByRole("tablist", { name: "Open files" });
  expect(within(tabs).getByRole("tab", { name: "plan.md" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(
    await screen.findByRole("heading", { level: 1, name: "The plan" }),
  ).toBeInTheDocument();
  expect(host.readDocument).toHaveBeenCalledWith({
    taskId: MEMBER_TASK_ID,
    path: "plan.md",
  });
  expect(host.readFile).not.toHaveBeenCalled();
  expect(
    screen.getByRole("img", { name: "From Léa's session · Read only" }),
  ).toBeInTheDocument();
});

it("follows the colleague's task on its own, so it stays current without its page", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })));
  await screen.findByRole("heading", { level: 1, name: "The plan" });

  await vi.waitFor(() => {
    expect(host.watchTask).toHaveBeenCalledOnce();
  });
});

it("says the documents could not be loaded when the colleague's task cannot be read", async () => {
  host.task.mockRejectedValue(new Error("no"));
  openPanel(onMemberTask(search({ doc: "plan.md" })), null);

  expect(
    await screen.findByText("Documents could not be loaded."),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("tablist", { name: "Open files" }),
  ).not.toBeInTheDocument();
  expect(host.readDocument).not.toHaveBeenCalled();
});

it("lists the colleague's documents, the initial prompt among them, under the '+', filters them, and opens one in a tab", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })));
  await screen.findByRole("heading", { level: 1, name: "The plan" });

  fireEvent.click(within(row()).getByRole("button", { name: "Open a file" }));

  const popover = await screen.findByRole("dialog", {
    name: "Files of the task",
  });
  expect(within(popover).getByText("lea/sso-for-the-console")).toBeVisible();
  const list = within(popover).getByRole("list", { name: "Artifacts" });
  expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  expect(within(list).getByText("task.md")).toBeInTheDocument();

  fireEvent.change(within(popover).getByRole("combobox"), {
    target: { value: "resea" },
  });
  const found = await within(popover).findAllByRole("option");
  expect(found).toHaveLength(1);
  fireEvent.click(found[0] as HTMLElement);

  expect(
    await screen.findByRole("heading", { level: 1, name: "Research" }),
  ).toBeInTheDocument();
  expect(router.state.location.search).toEqual({
    tabs: ["plan.md", "research.md"],
    doc: "research.md",
  });
});

it("opens a colleague's document in the full page from its button", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })));
  await screen.findByRole("heading", { level: 1, name: "The plan" });

  fireEvent.click(within(row()).getByRole("button", { name: "Full page" }));

  expect(
    await within(row()).findByRole("button", {
      name: "Full page",
      pressed: true,
    }),
  ).toBeInTheDocument();
  expect(router.state.location.search).toMatchObject({ full: true });
});

it("reads a colleague's document again when the task says it was written since", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })));
  await screen.findByRole("heading", { level: 1, name: "The plan" });
  host.files["plan.md"] = "# The new plan\n";

  act(() => {
    queryClient.setQueryData(
      memberTaskQuery(MEMBER_TASK_ID).queryKey,
      view([
        memberDocument("task.md"),
        memberDocument("plan.md", { updatedAt: "2026-11-24T11:00:00.000Z" }),
        memberDocument("research.md"),
      ]),
    );
  });

  expect(
    await screen.findByRole("heading", { level: 1, name: "The new plan" }),
  ).toBeInTheDocument();
});

it("reads a colleague's document again when it was written while no reader showed it", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })));
  await screen.findByRole("heading", { level: 1, name: "The plan" });
  closePanel();
  host.files["plan.md"] = "# The new plan\n";
  queryClient.setQueryData(
    memberTaskQuery(MEMBER_TASK_ID).queryKey,
    view([
      memberDocument("task.md"),
      memberDocument("plan.md", { updatedAt: "2026-11-24T11:00:00.000Z" }),
      memberDocument("research.md"),
    ]),
  );

  openPanel(onMemberTask(search({ doc: "plan.md" })), null);

  expect(
    await screen.findByRole("heading", { level: 1, name: "The new plan" }),
  ).toBeInTheDocument();
});

it("does not read a colleague's document again when it was not written while no reader showed it", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })));
  await screen.findByRole("heading", { level: 1, name: "The plan" });
  closePanel();
  host.readDocument.mockClear();

  openPanel(onMemberTask(search({ doc: "plan.md" })), null);

  expect(
    await screen.findByRole("heading", { level: 1, name: "The plan" }),
  ).toBeInTheDocument();
  expect(host.readDocument).not.toHaveBeenCalled();
});

it("keeps the reader of my own task on my task", async () => {
  host.readFile.mockResolvedValue(null);
  openPanel(`/tasks/${MY_TASK_ID}/work?${search({ doc: "plan.md" })}`);

  await vi.waitFor(() => {
    expect(host.readFile).toHaveBeenCalledWith({
      taskId: MY_TASK_ID,
      path: "plan.md",
    });
  });
  expect(host.readDocument).not.toHaveBeenCalled();
});

it("shows nothing until the colleague's task is known, even with a tab in the URL", async () => {
  openPanel(onMemberTask(search({ doc: "plan.md" })), null);
  await act(async () => {
    await router.load();
  });

  expect(
    screen.queryByRole("tablist", { name: "Open files" }),
  ).not.toBeInTheDocument();
  expect(host.readDocument).not.toHaveBeenCalled();
});

it("lists the documents of a colleague's task on no branch without a branch line", async () => {
  const shown = view([memberDocument("plan.md")]);
  openPanel(onMemberTask(search({ doc: "plan.md" })), {
    ...shown,
    task: { ...shown.task, branch: null },
  });
  await screen.findByRole("heading", { level: 1, name: "The plan" });

  fireEvent.click(within(row()).getByRole("button", { name: "Open a file" }));

  const popover = await screen.findByRole("dialog", {
    name: "Files of the task",
  });
  expect(
    within(popover).queryByRole("button", { name: /Copy/u }),
  ).not.toBeInTheDocument();
  expect(
    within(
      within(popover).getByRole("list", { name: "Artifacts" }),
    ).getAllByRole("listitem"),
  ).toHaveLength(1);
});

it("shows a colleague's document as paused while sharing is paused, with no content and no comments, and brings it back when the pause ends", async () => {
  host.incompatibility = {
    outdated: "app",
    version: "0.3.0",
    neededVersion: "0.4.0",
  };
  openPanel(onMemberTask(search({ doc: "plan.md" })));

  expect(
    await screen.findByText("Léa's document is paused"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/this version of Verdikt can no longer talk to it/u),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { level: 1, name: "The plan" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("img", { name: "From Léa's session · Read only" }),
  ).not.toBeInTheDocument();
  expect(host.readDocument).not.toHaveBeenCalled();

  host.incompatibility = null;
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: serverQuery().queryKey });
  });

  expect(
    await screen.findByRole("heading", { level: 1, name: "The plan" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("Léa's document is paused"),
  ).not.toBeInTheDocument();
});

it("lists the documents of a task I picked up, the most recently written first, with my branch and a search, while no tab is open, and opens one read only", async () => {
  openPanel(onPickedUpTask());

  const list = await screen.findByRole("list", { name: "Artifacts" });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    expect.stringContaining("plan.md"),
    expect.stringContaining("research.md"),
    expect.stringContaining("task.md"),
  ]);
  expect(within(row()).getByText("me/sso-for-the-console")).toBeVisible();
  expect(
    within(row()).getByRole("button", { name: "Copy branch name" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("combobox")).toBeInTheDocument();
  expect(
    screen.queryByRole("tablist", { name: "Open files" }),
  ).not.toBeInTheDocument();
  expect(host.readDocument).not.toHaveBeenCalled();

  fireEvent.click(within(list).getByRole("link", { name: /research\.md/u }));

  expect(
    await screen.findByRole("heading", { level: 1, name: "Research" }),
  ).toBeInTheDocument();
  expect(router.state.location.search).toEqual({
    tabs: ["research.md"],
    doc: "research.md",
  });
  expect(host.readDocument).toHaveBeenCalledWith({
    taskId: MEMBER_TASK_ID,
    path: "research.md",
  });
  expect(host.readFile).not.toHaveBeenCalled();
  expect(
    screen.getByRole("img", { name: "From Léa's session · Read only" }),
  ).toBeInTheDocument();
});

it("says a task I picked up has no documents yet while no tab is open", async () => {
  openPanel(onPickedUpTask(), view([]));

  expect(await screen.findByText(/No documents yet\./u)).toBeInTheDocument();
  expect(
    screen.queryByRole("list", { name: "Artifacts" }),
  ).not.toBeInTheDocument();
});

it("says the documents of a task I picked up could not be loaded while no tab is open", async () => {
  host.task.mockRejectedValue(new Error("no"));
  openPanel(onPickedUpTask(), null);

  expect(
    await screen.findByText("Documents could not be loaded."),
  ).toBeInTheDocument();
});

it("reads the tabs of a task I picked up from the team, read only, as its board page does", async () => {
  openPanel(onPickedUpTask(search({ tabs: ["plan.md"], doc: "plan.md" })));

  expect(
    await screen.findByRole("heading", { level: 1, name: "The plan" }),
  ).toBeInTheDocument();
  expect(host.readDocument).toHaveBeenCalledWith({
    taskId: MEMBER_TASK_ID,
    path: "plan.md",
  });
  expect(host.readFile).not.toHaveBeenCalled();
  expect(
    screen.getByRole("img", { name: "From Léa's session · Read only" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

  fireEvent.click(within(row()).getByRole("button", { name: "Open a file" }));
  const popover = await screen.findByRole("dialog", {
    name: "Files of the task",
  });
  expect(
    within(within(popover).getByRole("list", { name: "Artifacts" }))
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    expect.stringContaining("plan.md"),
    expect.stringContaining("research.md"),
    expect.stringContaining("task.md"),
  ]);
});

it("drops a tab whose file is not among the documents of a task I picked up, instead of saying it is not in this task", async () => {
  openPanel(
    onPickedUpTask(
      search({
        tabs: [".verdikt/tasks/sso/plan.md", "plan.md"],
        doc: ".verdikt/tasks/sso/plan.md",
      }),
    ),
  );

  const tabs = await screen.findByRole("tablist", { name: "Open files" });
  expect(
    within(tabs)
      .getAllByRole("tab")
      .map((tab) => tab.textContent),
  ).toEqual(["plan.md"]);
  expect(
    await screen.findByRole("heading", { level: 1, name: "The plan" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/is not in this task/u)).not.toBeInTheDocument();
  expect(host.readDocument).not.toHaveBeenCalledWith({
    taskId: MEMBER_TASK_ID,
    path: ".verdikt/tasks/sso/plan.md",
  });
});
