import type { Task } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouter,
} from "@tanstack/react-router";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import {
  NORTHWIND_ID,
  preferencesShowing,
  serverWith,
} from "~/__tests__/server-state";
import { CommandMenu } from "~/features/command-menu/components/command-menu";
import { agentQuery, agentsQuery } from "~/lib/agent-queries";
import {
  openInQuery,
  preferencesQuery,
  serverQuery,
  taskListQuery,
} from "~/lib/host-queries";

const MINE = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8d";
const SERVER = "https://verdikt.northwind.dev";
const LINK = `${SERVER}/d/${MINE}/plan.md`;

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<unknown>>(),
  list: vi.fn<() => Promise<unknown>>(),
  checkPaths: vi.fn<(input: unknown) => Promise<unknown>>(),
  task: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

const never = vi.hoisted(() => () => new Promise(() => undefined));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    label: {
      tasks: () => new Promise(() => undefined),
      used: () => new Promise(() => undefined),
    },
    comment: { listUnread: () => new Promise(() => undefined) },
    server: { get: () => host.get() },
    preference: {
      get: () => new Promise(() => undefined),
      set: () => new Promise(() => undefined),
    },
    task: {
      create: () => new Promise(() => undefined),
      worktreePresence: () => new Promise(() => undefined),
      list: () => host.list(),
      archive: never,
      archiveSettled: never,
      restore: never,
      restoreSettled: never,
      restoreWorktree: never,
      turn: never,
      pin: never,
      unpin: never,
    },
    session: {
      archive: never,
      restore: never,
      turn: never,
      markUnread: never,
    },
    document: { checkPaths: (input: unknown) => host.checkPaths(input) },
    team: {
      pickUp: () => new Promise(() => undefined),
      task: (input: unknown) => host.task(input),
      putDown: never,
    },
    openIn: { list: never, openTask: never },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: never,
    },
    repo: { list: never },
    tool: { groups: () => new Promise(() => undefined) },
    flow: {
      list: never,
      taskRuns: never,
      run: never,
      next: never,
      rerunStep: never,
    },
  };
  return {
    orpc: createTanstackQueryUtils(client as never),
    hostPlatform: null,
  };
});

const TASK: Task = {
  id: MINE,
  title: "Fix the login",
  orgId: NORTHWIND_ID,
  pinned: false,
  pickedUp: null,
  sessions: [],
  repoName: "platform",
  branch: null,
  worktree: {
    kind: "worktree",
    status: "ready",
    path: "/repos/platform",
    failure: null,
  },
  state: "on",
};

const CONNECTED = serverWith({
  organisation: { name: "Northwind" },
  server: { origin: SERVER, host: "verdikt.northwind.dev" },
  account: { email: "ada@northwind.dev", role: "member", name: null },
  link: "reachable",
  incompatibility: null,
});

const scrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);

beforeEach(() => {
  for (const call of Object.values(host)) {
    call.mockReset();
  }
  host.get.mockResolvedValue(CONNECTED);
  host.list.mockResolvedValue({
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.checkPaths.mockResolvedValue({
    paths: [{ path: "plan.md", kind: "markdown" }],
  });
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (scrollIntoView === undefined) {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  } else {
    Object.defineProperty(Element.prototype, "scrollIntoView", scrollIntoView);
  }
});

function Menu({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  return (
    <CommandMenu
      open={open}
      opener={null}
      onOpenChange={(next) => {
        onOpenChange(next);
        setOpen(next);
      }}
      router={router}
      onScreen={null}
      documentOnScreen={null}
      archived={null}
      onSearch={() => undefined}
      onFieldFocus={() => undefined}
    />
  );
}

async function renderMenu(server: unknown) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [TASK],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  queryClient.setQueryData(serverQuery().queryKey, server as never);
  queryClient.setQueryData(
    preferencesQuery().queryKey,
    preferencesShowing(NORTHWIND_ID),
  );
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
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <Menu onOpenChange={onOpenChange} />
        <Outlet />
      </>
    ),
  });
  const page = (path: string) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: () => null,
    });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      page("/"),
      page("/tasks/$taskId"),
      page("/board/tasks/$taskId"),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const field = await screen.findByRole("combobox");
  await screen.findByRole("group", { name: "Go to" });
  return { field, onOpenChange, location: () => router.state.location };
}

function paste(field: HTMLElement, value: string): void {
  fireEvent.change(field, { target: { value } });
}

it("shows a pasted link of mine as its document alone, and Enter opens it", async () => {
  const { field, onOpenChange, location } = await renderMenu(CONNECTED);

  paste(field, ` ${LINK} `);

  const group = await screen.findByRole("group", { name: "Verdikt link" });
  expect(screen.getAllByRole("group", { name: /./u })).toEqual([group]);
  expect(
    within(group)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["plan.mdFix the loginOpen document↵"]);
  expect(
    screen.getByText("A pasted Verdikt link opens its document"),
  ).toBeVisible();
  expect(screen.queryByText("Navigate")).not.toBeInTheDocument();

  fireEvent.keyDown(field, { key: "Enter" });

  await waitFor(() => {
    expect(location().pathname).toBe(`/tasks/${MINE}`);
  });
  expect(location().search).toMatchObject({
    doc: "plan.md",
    tabs: ["plan.md"],
  });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("opens a link of mine pasted without its scheme", async () => {
  const { field, location } = await renderMenu(CONNECTED);

  paste(field, LINK.replace("https://", ""));

  const group = await screen.findByRole("group", { name: "Verdikt link" });
  expect(within(group).getByRole("option")).toHaveTextContent(
    "plan.mdFix the loginOpen document",
  );
  fireEvent.keyDown(field, { key: "Enter" });

  await waitFor(() => {
    expect(location().pathname).toBe(`/tasks/${MINE}`);
  });
});

it("says why a pasted link does not open in solo, and clearing it brings the menu back", async () => {
  const { field } = await renderMenu(serverWith(null));

  paste(field, LINK);

  const row = await screen.findByRole("option", {
    name: /Verdikt is in solo mode/u,
  });
  expect(row).toHaveAttribute("aria-disabled", "true");
  expect(row).toHaveTextContent("Connect to an organization to open links");
  expect(row).not.toHaveTextContent("verdikt.northwind.dev");
  expect(host.list).not.toHaveBeenCalled();

  paste(field, "");

  expect(
    await screen.findByRole("group", { name: "Go to" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("group", { name: "Verdikt link" }),
  ).not.toBeInTheDocument();
  expect(screen.getByText("Navigate")).toBeVisible();
});

it("searches a pasted link of another server as plain text, naming nothing and asking nothing", async () => {
  const { field } = await renderMenu(CONNECTED);
  const elsewhere = `https://verdikt.acme-corp.io/d/${MINE}/plan.md`;

  paste(field, elsewhere);

  expect(
    await screen.findByText(`No results for “${elsewhere}”`),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("group", { name: "Verdikt link" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByText(/another organization|you are on/u),
  ).not.toBeInTheDocument();
  expect(screen.getByText("Navigate")).toBeVisible();
  expect(host.list).not.toHaveBeenCalled();
  expect(host.checkPaths).not.toHaveBeenCalled();
  expect(host.task).not.toHaveBeenCalled();
});

it("reads nothing more from the host for ordinary text", async () => {
  const { field } = await renderMenu(CONNECTED);

  paste(field, "fix the login");

  expect(
    await screen.findByRole("group", { name: "Tasks" }),
  ).toBeInTheDocument();
  expect(host.get).not.toHaveBeenCalled();
  expect(host.list).not.toHaveBeenCalled();
  expect(host.checkPaths).not.toHaveBeenCalled();
});

it("opens a member's pasted link on the Board's task view with Enter, and closes", async () => {
  const alans = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8e";
  host.task.mockResolvedValue({
    task: {
      taskId: alans,
      title: "Speed up the board",
      repoName: "platform",
      branch: null,
      createdAt: "2026-11-20T10:00:00.000Z",
      archivedAt: null,
    },
    member: { id: "alan", name: "Alan" },
    documents: [
      {
        id: "plan",
        path: "plan.md",
        size: 10,
        updatedAt: "2026-11-20T10:00:00.000Z",
        openComments: 0,
        title: null,
        excerpt: null,
      },
    ],
    next: 1,
  });
  const { field, onOpenChange, location } = await renderMenu(CONNECTED);

  paste(field, `${SERVER}/d/${alans}/plan.md`);

  expect(
    await screen.findByRole("option", {
      name: /plan\.mdAlan · Speed up the board/u,
    }),
  ).toBeInTheDocument();
  fireEvent.keyDown(field, { key: "Enter" });

  await waitFor(() => {
    expect(location().pathname).toBe(`/board/tasks/${alans}`);
  });
  expect(location().search).toMatchObject({ doc: "plan.md" });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("says a pasted link could not be read when the host fails", async () => {
  host.checkPaths.mockRejectedValue(new Error("down"));
  const { field, onOpenChange } = await renderMenu(CONNECTED);

  paste(field, LINK);

  const row = await screen.findByRole("option", {
    name: /Could not read this link/u,
  });
  expect(row).toHaveAttribute("aria-disabled", "true");
  fireEvent.keyDown(field, { key: "Enter" });
  expect(onOpenChange).not.toHaveBeenCalled();
});
