import type { ArchivedList } from "@repo/sdk";
import { SHORTCUT_MESSAGE } from "@repo/sdk/electron-bridge";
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
import {
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { CommandMenuContainer } from "~/features/command-menu/command-menu.container";
import { agentQuery, agentsQuery } from "~/lib/agent-queries";
import { validateArchivedSearch } from "~/lib/archived-search";
import { openInQuery, taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  shown: "0193f5a0-7c1e-7a00-8000-000000000001",
  archived: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async (importOriginal) => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  return {
    ...(await importOriginal<object>()),
    orpc: createTanstackQueryUtils({
      label: {
        tasks: () => new Promise(() => undefined),
        used: () => new Promise(() => undefined),
      },
      comment: { listUnread: () => new Promise(() => undefined) },
      server: {
        get: () => Promise.resolve({ connections: [], shown: host.shown }),
      },
      preference: {
        get: () => new Promise(() => undefined),
        set: () => new Promise(() => undefined),
      },
      task: {
        create: () => new Promise(() => undefined),
        worktreePresence: () => new Promise(() => undefined),
        archive: () => new Promise(() => undefined),
        archiveSettled: () => new Promise(() => undefined),
        restore: () => new Promise(() => undefined),
        restoreSettled: () => new Promise(() => undefined),
        restoreWorktree: () => new Promise(() => undefined),
        list: () => new Promise(() => undefined),
        archived: (input: unknown) => host.archived(input),
        turn: () => new Promise(() => undefined),
        pin: () => new Promise(() => undefined),
        unpin: () => new Promise(() => undefined),
      },
      session: {
        archive: () => new Promise(() => undefined),
        restore: () => new Promise(() => undefined),
        turn: () => new Promise(() => undefined),
        markUnread: () => new Promise(() => undefined),
      },
      openIn: {
        list: () => new Promise(() => undefined),
        openTask: () => new Promise(() => undefined),
      },
      repo: { list: () => new Promise(() => undefined) },
      agentProvider: {
        list: () => Promise.resolve({ agents: AGENTS }),
        find: () => new Promise(() => undefined),
      },
      team: {
        pickUp: () => new Promise(() => undefined),
        putDown: () => new Promise(() => undefined),
      },
      tool: { groups: () => new Promise(() => undefined) },
      flow: {
        list: () => new Promise(() => undefined),
        taskRuns: () => new Promise(() => undefined),
        run: () => new Promise(() => undefined),
        next: () => new Promise(() => undefined),
        rerunStep: () => new Promise(() => undefined),
      },
    } as never),
  };
});

const ARCHIVED: ArchivedList = {
  tasks: [
    {
      id: "0190a4c0-0000-7000-8000-000000000001",
      title: "Rate card export",
      repoName: "platform",
      flowName: null,
      sessionCount: 2,
      documentCount: null,
      onCheckout: false,
      archivedAt: "2026-11-12T12:00:00.000Z",
    },
  ],
  sessions: [
    {
      id: "0190a4c0-0000-7000-8000-000000000011",
      title: "Benchmark against staging",
      taskId: "0190a4c0-0000-7000-8000-000000000021",
      taskTitle: "Rate limiting on the public API",
      repoName: "platform",
      archivedAt: "2026-11-14T12:00:00.000Z",
    },
  ],
  flowConversations: [],
  toolConversations: [],
};

const scrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

beforeAll(async () => {
  await import("~/features/command-menu/components/command-menu");
});

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
  const idle = {
    requestIdleCallback: window.requestIdleCallback,
    cancelIdleCallback: window.cancelIdleCallback,
  };
  window.requestIdleCallback = (run) => window.setTimeout(run, 0);
  window.cancelIdleCallback = (handle) => {
    window.clearTimeout(handle);
  };
  onTestFinished(() => {
    Object.assign(window, idle);
  });
  host.archived.mockReset();
  host.archived.mockResolvedValue(ARCHIVED);
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (scrollIntoView === undefined) {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  } else {
    Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  }
});

function pressCommandK(): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: window,
        data: {
          type: SHORTCUT_MESSAGE,
          shortcut: { id: "command-menu", index: 0 },
        },
      }),
    );
  });
}

function type(text: string): void {
  fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });
}

async function renderHome() {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <CommandMenuContainer />
        <Outlet />
      </>
    ),
  });
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <p>Home page</p>,
  });
  const archived = createRoute({
    getParentRoute: () => rootRoute,
    path: "/archived",
    validateSearch: validateArchivedSearch,
    component: () => <p>Archived page</p>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, archived]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  queryClient.setQueryData(openInQuery().queryKey, {
    items: [],
    detected: true,
  });
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  queryClient.setQueryData(agentQuery("codex").queryKey, {
    installation: null,
  });
  queryClient.setQueryData(agentQuery("claude").queryKey, {
    installation: { path: "/usr/local/bin/claude", version: "2.1.0" },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText("Home page");
  return {
    location: () => ({
      pathname: router.state.location.pathname,
      search: router.state.location.search,
    }),
  };
}

async function openOnArchivedRow(): Promise<HTMLElement> {
  pressCommandK();
  await screen.findByRole("group", { name: "Go to" });
  type("bench");
  const archived = await screen.findByRole("group", { name: "Archived" });
  return within(archived).getByRole("option", {
    name: /Benchmark against staging/u,
  });
}

it("asks the host for the archives only once something is typed, and only once", async () => {
  await renderHome();
  pressCommandK();
  await screen.findByRole("group", { name: "Go to" });

  expect(host.archived).not.toHaveBeenCalled();

  type("b");
  await screen.findByRole("group", { name: "Archived" });
  type("be");
  type("bench");
  pressCommandK();
  pressCommandK();
  type("rate");
  await screen.findByRole("group", { name: "Archived" });

  expect(host.archived).toHaveBeenCalledOnce();
  expect(host.archived).toHaveBeenCalledWith({ orgId: host.shown });
});

it("does not ask the host for the archives when only spaces are typed", async () => {
  await renderHome();
  pressCommandK();
  await screen.findByRole("group", { name: "Go to" });

  type("   ");
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  });

  expect(host.archived).not.toHaveBeenCalled();
});

it("shows an archived session greyed out under Archived, with its task", async () => {
  await renderHome();

  const row = await openOnArchivedRow();

  expect(row).toHaveAttribute("data-faded", "true");
  expect(row).toHaveAttribute("aria-disabled", "false");
  expect(row).toHaveTextContent(
    "Benchmark against stagingRate limiting on the public APIArchived",
  );
});

it("opens the Archived page searched on the archived row's name on Enter", async () => {
  const { location } = await renderHome();
  await openOnArchivedRow();

  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });

  expect(await screen.findByText("Archived page")).toBeInTheDocument();
  expect(location()).toEqual({
    pathname: "/archived",
    search: { aq: "Benchmark against staging", show: "all" },
  });
});

it("opens the Archived page searched on the archived row's name on a click", async () => {
  const { location } = await renderHome();
  const row = await openOnArchivedRow();

  fireEvent.click(row);

  expect(await screen.findByText("Archived page")).toBeInTheDocument();
  expect(location()).toEqual({
    pathname: "/archived",
    search: { aq: "Benchmark against staging", show: "all" },
  });
});
