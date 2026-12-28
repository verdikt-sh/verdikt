import type { AgentModel, AgentModels, Preferences } from "@repo/sdk";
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
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CLAUDE } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { TooltipProvider } from "~/components/ui/tooltip";
import { NewTaskContainer } from "~/features/new-task/new-task.container";
import { agentModelsQuery } from "~/lib/agent-queries";
import {
  flowListQuery,
  preferencesQuery,
  repoListQuery,
  skillListQuery,
  taskListQuery,
} from "~/lib/host-queries";
import { validateNewTaskSearch } from "~/lib/new-task-search";

const host = vi.hoisted(() => ({
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  pending: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const client = {
    task: { list: () => host.pending(), create: host.create },
    repo: { list: () => host.pending(), add: () => host.pending() },
    preference: { get: () => host.pending(), set: () => host.pending() },
    skill: { list: () => host.pending() },
    flow: {
      prepare: () =>
        Promise.resolve({
          flow: null,
          refused: null,
          missing: [],
          missingAgents: [],
          secrets: [],
          tools: null,
          signIns: [],
          flowTrusts: [],
          questions: [],
        }),
    },
    agentProvider: { find: () => host.pending(), models: () => host.pending() },
  };
  return fakeHost(client as never);
});

const REPO = {
  id: "0190a4c0-0000-7000-8000-0000000000aa",
  name: "platform",
  firstName: "ada",
  root: "/code/platform",
  startBranch: null,
};
const PREFERENCES: Preferences = {
  theme: "system",
  lightTheme: "light",
  darkTheme: "dark",
  firstLaunch: "done",
  lastRepo: null,
  model: "claude-opus-4-1",
  effort: "high",
  permissionMode: "own",
  fastMode: false,
  agent: null,
  defaultAgent: null,
  agentChoices: {},
  notifyReplyFinished: true,
  notifyNeedsYou: true,
  notifyFlows: true,
  notifyComments: true,
  notifyStorage: true,
  notificationSound: true,
  reportWriter: "agent",
  reportPostsWithGh: true,
  reportAttachesActions: true,
  shortcuts: {},
  currentOrganisation: null,
};
const OPUS: AgentModel = {
  value: "opus",
  displayName: "Opus",
  description: null,
  effortLevels: ["high"],
  supportsFastMode: false,
  isDefault: false,
  disabled: false,
  version: null,
  older: false,
  resolvedModel: null,
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.create.mockReset();
  host.create.mockReturnValue(new Promise(() => undefined));
  host.pending.mockReturnValue(new Promise(() => undefined));
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openNewTask(models: AgentModels): Promise<void> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(repoListQuery().queryKey, { repos: [REPO] });
  queryClient.setQueryData(preferencesQuery().queryKey, PREFERENCES);
  queryClient.setQueryData(skillListQuery(REPO.id).queryKey, {
    skills: [],
    outranked: [],
    folders: { project: [], personal: [] },
  });
  queryClient.setQueryData(agentModelsQuery(CLAUDE.id).queryKey, models);
  queryClient.setQueryData(flowListQuery(REPO.id).queryKey, { flows: [] });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    ),
  });
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        createRoute({
          getParentRoute: () => appRoute,
          path: "/new-task",
          validateSearch: validateNewTaskSearch,
          component: NewTaskContainer,
        }),
      ]),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <p>Session</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/new-task?flow=none"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const prompt = await screen.findByRole("textbox", { name: "Prompt" });
  fireEvent.change(prompt, { target: { value: "Fix the login" } });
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

it("refuses a kept model Claude Code no longer offers: says why, and Launch and ⌘↵ create nothing", async () => {
  await openNewTask({ models: [OPUS], complete: true, hooksOff: false });

  expect(screen.getByRole("alert")).toHaveTextContent(
    "The agent of this session no longer offers its model. Start a new session with another model.",
  );
  expect(
    screen.getByRole("button", { name: "Model: claude-opus-4-1" }),
  ).toBeVisible();
  pressConfirm();
  fireEvent.click(screen.getByRole("button", { name: /^Launch/u }));

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.create).not.toHaveBeenCalled();
});

it("launches a kept full id while Claude Code gave no list", async () => {
  await openNewTask({ models: [OPUS], complete: false, hooksOff: false });

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  pressConfirm();

  await vi.waitFor(() => {
    expect(host.create).toHaveBeenCalledWith(
      expect.objectContaining({
        session: expect.objectContaining({ model: "claude-opus-4-1" }),
      }),
    );
  });
});
