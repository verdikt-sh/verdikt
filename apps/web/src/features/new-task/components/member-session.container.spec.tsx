import { ORPCError } from "@orpc/client";
import type {
  ClaudeModels,
  MemberDocument,
  MemberTaskView,
  Preferences,
  RepoList,
  SharedFolders,
  Task,
  TaskList,
} from "@repo/sdk";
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
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { MemberSessionContainer } from "~/features/new-task/member-session.container";
import {
  claudeModelsQuery,
  preferencesQuery,
  repoListQuery,
  sharedFoldersQuery,
  taskListQuery,
} from "~/lib/host-queries";

type Incompatibility = {
  outdated: "app" | "server";
  version: string;
  neededVersion: string;
};

const host = vi.hoisted(() => ({
  mode: "organisation" as "organisation" | "solo",
  incompatibility: null as Incompatibility | null,
  memberTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  startSession: vi.fn<(input: unknown) => Promise<unknown>>(),
  listTasks: vi.fn<() => Promise<unknown>>(),
  sharedFolders: vi.fn<() => Promise<unknown>>(),
  listRepos: vi.fn<() => Promise<unknown>>(),
  getPreferences: vi.fn<() => Promise<unknown>>(),
  setPreference: vi.fn<(input: unknown) => Promise<unknown>>(),
  listSkills: vi.fn<(input: unknown) => Promise<unknown>>(),
  findClaudeCode: vi.fn<() => Promise<unknown>>(),
  listModels: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    server: {
      get: () =>
        Promise.resolve({
          connection:
            host.mode === "solo"
              ? null
              : {
                  organisation: { name: "Northwind" },
                  incompatibility: host.incompatibility,
                },
        }),
    },
    sync: { mode: () => Promise.resolve({ mode: host.mode }) },
    team: {
      task: (input: unknown) => host.memberTask(input),
      documentPath: () => Promise.resolve({ path: null }),
      watchTask: (input: unknown) => host.watchTask(input),
      startSession: (input: unknown) => host.startSession(input),
      sharedFolders: () => host.sharedFolders(),
    },
    task: { list: () => host.listTasks() },
    repo: {
      list: () => host.listRepos(),
      add: () => new Promise(() => undefined),
    },
    preference: {
      get: () => host.getPreferences(),
      set: (input: unknown) => host.setPreference(input),
    },
    skill: { list: (input: unknown) => host.listSkills(input) },
    claudeCode: {
      find: () => host.findClaudeCode(),
      models: () => host.listModels(),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
  };
});

const MEMBER_TASK_ID = "0190a4c0-0000-7000-8000-000000000042";
const MINE_ID = "0190a4c0-0000-7000-8000-000000000001";
const PLATFORM = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
};
const PREFERENCES: Preferences = {
  theme: "system",
  firstLaunch: "done",
  lastRepo: null,
  model: "opus",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
};
const MODELS: ClaudeModels = {
  source: "aliases",
  hooksOff: false,
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: "For complex tasks",
      effortLevels: ["low", "medium", "high", "xhigh", "max"],
      supportsFastMode: true,
      isDefault: false,
      disabled: false,
      version: null,
      older: false,
      resolvedModel: null,
    },
  ],
};
const MINE: Task = {
  id: MINE_ID,
  title: "Dark mode",
  pinned: false,
  sessions: [],
  repoName: "widget",
  branch: null,
  worktree: { status: "ready", path: "/repos/platform", failure: null },
  state: "on",
};
const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function memberDocument(path: string): MemberDocument {
  return {
    id: `id-${path}`,
    path,
    size: 100,
    updatedAt: "2026-11-24T10:00:00.000Z",
    openComments: 0,
    title: null,
    excerpt: null,
  };
}

function viewWith(paths: readonly string[]): NonNullable<MemberTaskView> {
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
    documents: paths.map(memberDocument),
    next: paths.length,
  };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.mode = "organisation";
  host.incompatibility = null;
  for (const call of Object.values(host)) {
    if (typeof call === "function") call.mockReset();
  }
  host.memberTask.mockResolvedValue(
    viewWith(["plan.md", "task.md", "research.md", "notes.md"]),
  );
  host.watchTask.mockReturnValue(new Promise(() => undefined));
  host.listTasks.mockReturnValue(new Promise(() => undefined));
  host.sharedFolders.mockReturnValue(new Promise(() => undefined));
  host.listRepos.mockReturnValue(new Promise(() => undefined));
  host.getPreferences.mockReturnValue(new Promise(() => undefined));
  host.setPreference.mockResolvedValue(null);
  host.listSkills.mockReturnValue(new Promise(() => undefined));
  host.findClaudeCode.mockResolvedValue({
    installation: { path: "/usr/local/bin/claude" },
  });
  host.listModels.mockReturnValue(new Promise(() => undefined));
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function openComposer() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, {
    tasks: [MINE],
  });
  queryClient.setQueryData<SharedFolders>(sharedFoldersQuery().queryKey, {
    folders: [],
  });
  queryClient.setQueryData<RepoList>(repoListQuery().queryKey, {
    repos: [PLATFORM],
  });
  queryClient.setQueryData(preferencesQuery().queryKey, PREFERENCES);
  queryClient.setQueryData(claudeModelsQuery().queryKey, MODELS);
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <ToasterMount />
          <header aria-label="Header">
            <HeaderSlot name="title" />
          </header>
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const app = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: () => <Outlet />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/board/tasks/$taskId/new-session",
          component: MemberSessionContainer,
        }).update({ id: "/board/tasks/$taskId_/new-session" } as never),
        createRoute({
          getParentRoute: () => app,
          path: "/board/tasks/$taskId",
          component: () => <p>The member's task</p>,
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => <p>My session</p>,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/board/tasks/${MEMBER_TASK_ID}/new-session`],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    pathname: () => router.state.location.pathname,
    taskIds: () =>
      queryClient
        .getQueryData<TaskList>(taskListQuery().queryKey)
        ?.tasks.map(({ id }) => id),
    folders: () =>
      queryClient.getQueryData<SharedFolders>(sharedFoldersQuery().queryKey)
        ?.folders,
  };
}

async function emptyPrompt(): Promise<HTMLElement> {
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(prompt, { target: { value: "" } });
  return prompt;
}

function header(): HTMLElement {
  return screen.getByRole("banner", { name: "Header" });
}

function pressConfirm(): void {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

it("asks for a session of mine from the member's task: breadcrumb, subtitle, source, prompt and note", async () => {
  openComposer();

  const prompt = await emptyPrompt();
  expect(prompt).toHaveFocus();
  expect(prompt).toHaveAttribute(
    "placeholder",
    "What should Claude do with Léa's documents?",
  );
  expect(
    within(header()).getByRole("heading", { level: 1, name: "New session" }),
  ).toBeInTheDocument();
  expect(
    within(header()).getByRole("link", { name: "SSO for the console" }),
  ).toHaveAttribute("href", `/board/tasks/${MEMBER_TASK_ID}`);
  expect(screen.getByText(/^From Léa Moreau's/u)).toHaveTextContent(
    "From Léa Moreau's SSO for the console, as a task of yours",
  );
  expect(screen.getByText("4 documents in")).toHaveTextContent(
    "4 documents in .verdikt/shared/",
  );
  expect(screen.getByText("Read only")).toBeInTheDocument();
  expect(screen.getAllByText("SSO for the console")).toHaveLength(3);
  expect(
    screen.getByText(/^A new worktree on/u, { selector: "p" }),
  ).toHaveTextContent(
    "A new worktree on ada/…, then .verdikt/launch.sh, then Claude.",
  );
  expect(
    screen.getByRole("button", { name: /^Repository/u }),
  ).toBeInTheDocument();
});

it("counts a single document in the singular", async () => {
  host.memberTask.mockResolvedValue(viewWith(["plan.md"]));
  openComposer();

  expect(await screen.findByText("1 document in")).toBeInTheDocument();
});

it("launches with the button: my task and its link to the member's task at once, then my session opens", async () => {
  host.startSession.mockReturnValue(new Promise(() => undefined));
  const { pathname, taskIds, folders } = openComposer();
  const prompt = await emptyPrompt();
  fireEvent.change(prompt, { target: { value: "Check the plan" } });

  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));

  await vi.waitFor(() => {
    expect(host.startSession).toHaveBeenCalledOnce();
  });
  const [input] = host.startSession.mock.calls[0] ?? [];
  const { id, session } = input as { id: string; session: { id: string } };
  expect(input).toEqual({
    id: expect.stringMatching(UUID_V7),
    prompt: "Check the plan",
    repoId: PLATFORM.id,
    session: {
      id: expect.stringMatching(UUID_V7),
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    },
    memberTaskId: MEMBER_TASK_ID,
  });
  expect(taskIds()).toEqual([id, MINE_ID]);
  expect(folders()).toEqual([
    { taskId: id, memberTaskId: MEMBER_TASK_ID, memberName: "Léa Moreau" },
  ]);
  await vi.waitFor(() => {
    expect(pathname()).toBe(`/tasks/${id}/sessions/${session.id}`);
  });
});

it("launches with ⌘↵", async () => {
  host.startSession.mockReturnValue(new Promise(() => undefined));
  openComposer();
  const prompt = await emptyPrompt();
  fireEvent.change(prompt, { target: { value: "Check the plan" } });

  pressConfirm();

  await vi.waitFor(() => {
    expect(host.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ memberTaskId: MEMBER_TASK_ID }),
    );
  });
});

it("sends nothing for an empty prompt", async () => {
  openComposer();
  await emptyPrompt();

  pressConfirm();
  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));

  expect(host.startSession).not.toHaveBeenCalled();
});

it("holds a prompt that is too long back, says why, and sends nothing", async () => {
  openComposer();
  const prompt = await emptyPrompt();
  fireEvent.change(prompt, { target: { value: "x".repeat(100_001) } });

  pressConfirm();

  expect(screen.getByRole("alert")).toHaveTextContent(
    "This prompt is too long to start Claude Code with.",
  );
  expect(host.startSession).not.toHaveBeenCalled();
});

it("takes my task and the link away, says why, and gives the prompt back when the member's task is gone", async () => {
  host.startSession.mockRejectedValue(
    new ORPCError("TEAM.MEMBER_TASK_GONE", {
      message: "TEAM.MEMBER_TASK_GONE",
    }),
  );
  const { pathname, taskIds, folders } = openComposer();
  const prompt = await emptyPrompt();
  fireEvent.change(prompt, { target: { value: "Check the plan" } });

  pressConfirm();

  expect(
    await screen.findByText("This task is no longer shared with you."),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(pathname()).toBe(`/board/tasks/${MEMBER_TASK_ID}/new-session`);
  });
  await vi.waitFor(() => {
    expect(screen.getByRole("textbox", { name: "Prompt" })).toHaveValue(
      "Check the plan",
    );
  });
  expect(taskIds()).toEqual([MINE_ID]);
  expect(folders()).toEqual([]);
});

it("says the task could not be created when the host gives no reason", async () => {
  host.startSession.mockRejectedValue(new Error("lost"));
  openComposer();
  const prompt = await emptyPrompt();
  fireEvent.change(prompt, { target: { value: "Check the plan" } });

  pressConfirm();

  expect(
    await screen.findByText("The task could not be created."),
  ).toBeInTheDocument();
});

it("goes back to the member's task with Esc while the prompt is empty", async () => {
  const { pathname } = openComposer();
  const prompt = await emptyPrompt();

  fireEvent.keyDown(prompt, { key: "Escape", code: "Escape" });

  await vi.waitFor(() => {
    expect(pathname()).toBe(`/board/tasks/${MEMBER_TASK_ID}`);
  });
});

it("says it needs Claude Code in place of its form when Claude Code is missing, and keeps the breadcrumb", async () => {
  host.findClaudeCode.mockResolvedValue({ installation: null });
  openComposer();

  expect(
    await screen.findByText(
      "Needs Claude Code, which is not installed on this Mac.",
    ),
  ).toBeInTheDocument();
  expect(
    await within(header()).findByRole("link", { name: "SSO for the console" }),
  ).toHaveAttribute("href", `/board/tasks/${MEMBER_TASK_ID}`);
  expect(
    within(header()).getByRole("heading", { level: 1, name: "New session" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Prompt" }),
  ).not.toBeInTheDocument();
});

it("says the member's task is paused when this app is too old, keeps the breadcrumb, and offers no prompt", async () => {
  host.incompatibility = {
    outdated: "app",
    version: "1.0.0",
    neededVersion: "2.0.0",
  };
  openComposer();

  expect(await screen.findByText("Léa's task is paused")).toBeInTheDocument();
  expect(
    within(header()).getByRole("link", { name: "SSO for the console" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Prompt" }),
  ).not.toBeInTheDocument();
  expect(host.watchTask).not.toHaveBeenCalled();
});

it("says the member archived the task in place of its form, and keeps the breadcrumb", async () => {
  host.memberTask.mockResolvedValue({
    ...viewWith(["plan.md"]),
    task: {
      ...viewWith(["plan.md"]).task,
      archivedAt: "2026-11-25T10:00:00.000Z",
    },
  });
  openComposer();

  expect(
    await screen.findByText(
      "Léa archived this task, so no session starts from its documents.",
    ),
  ).toBeInTheDocument();
  expect(
    within(header()).getByRole("link", { name: "SSO for the console" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Prompt" }),
  ).not.toBeInTheDocument();
});

it("says the page is not found when the member's task is not shared", async () => {
  host.memberTask.mockResolvedValue(null);
  openComposer();

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
  expect(
    screen.queryByRole("textbox", { name: "Prompt" }),
  ).not.toBeInTheDocument();
});

it("says the page is not found without an organisation", async () => {
  host.mode = "solo";
  openComposer();

  expect(await screen.findByText("Page not found")).toBeInTheDocument();
});
