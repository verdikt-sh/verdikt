import { ORPCError } from "@orpc/client";
import type { TaskList } from "@repo/sdk";
import type { TerminalExit, TerminalHandle } from "@repo/sdk/terminal-channel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { resetStores } from "~/__tests__/resettable-stores";
import { TaskShellContainer } from "~/features/terminal/task-shell.container";
import { taskListQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  open: vi.fn<(options: unknown) => Promise<unknown>>(),
  attach: vi.fn<(terminalId: string) => Promise<unknown>>(),
  never: vi.fn<() => Promise<unknown>>(() => new Promise(() => undefined)),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { pickUp: () => new Promise(() => undefined) },
    agentAccount: { overview: () => host.never() },
    task: { list: () => host.never(), create: () => host.never() },
    openIn: { list: () => host.never(), openFile: () => host.never() },
  };
  return {
    openHostTerminal: (options: unknown) => host.open(options),
    attachHostTerminal: (terminalId: string) => host.attach(terminalId),
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

vi.mock("~/features/terminal/components/terminal-view", () => ({
  terminalFontLoaded: Promise.resolve(),
  TerminalView: ({
    label,
    surface,
    paths,
    shiftEnter,
  }: {
    terminalId: string;
    label?: string;
    surface?: string;
    paths: { root: string | null };
    shiftEnter?: string;
  }) => (
    <main
      aria-label={label}
      data-surface={surface}
      data-shift-enter={shiftEnter}
      data-root={paths.root ?? "none"}
    >
      terminal
    </main>
  ),
}));

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

type FakeHandle = TerminalHandle & {
  exit(exit: TerminalExit): void;
  lose(): void;
};

const TASK_LIST: TaskList = {
  tasks: [
    {
      id: TASK_ID,
      title: "Fix the login",
      orgId: null,
      pinned: false,
      pickedUp: null,
      sessions: [],
      repoName: "platform",
      branch: null,
      worktree: {
        kind: "worktree",
        status: "ready",
        path: "/w/fix-login",
        failure: null,
      },
      state: "on",
    },
  ],
  flowConversations: [],
  toolConversations: [],
  automationRuns: [],
};

function fakeHandle(terminalId: string): FakeHandle {
  const exits = new Set<(exit: TerminalExit) => void>();
  const losses = new Set<() => void>();
  return {
    terminalId,
    input: vi.fn(),
    acknowledge: vi.fn(),
    setVisible: vi.fn(),
    resize: vi.fn(async () => undefined),
    onOutput: () => () => undefined,
    onSnapshot: () => () => undefined,
    onExit(listener) {
      exits.add(listener);
      return () => exits.delete(listener);
    },
    onLost(listener) {
      losses.add(listener);
      return () => losses.delete(listener);
    },
    close: async () => undefined,
    exit(exit) {
      for (const listener of exits) listener(exit);
    },
    lose() {
      for (const listener of losses) listener();
    },
  };
}

beforeEach(async () => {
  await (
    await import("~/features/terminal/components/loaded-terminal-view")
  ).TERMINAL_VIEW.load();
  sessionStorage.clear();
  resetStores();
  host.open.mockReset();
  host.attach.mockReset();
});

function openShellRoute(
  container: typeof TaskShellContainer = TaskShellContainer,
): () => void {
  const rootRoute = createRootRoute();
  const app = createRoute({ getParentRoute: () => rootRoute, id: "_app" });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/work",
          component: container,
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/work`],
    }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, TASK_LIST);
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  ).unmount;
}

it("opens the task's login shell when it mounts, and shows it", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));

  openShellRoute();

  expect(
    await screen.findByRole("main", { name: "Task shell" }),
  ).toHaveTextContent("terminal");
  expect(screen.getByRole("main", { name: "Task shell" })).not.toHaveAttribute(
    "data-surface",
  );
  expect(screen.getByRole("main", { name: "Task shell" })).not.toHaveAttribute(
    "data-shift-enter",
  );
  expect(host.open).toHaveBeenCalledExactlyOnceWith({
    program: "shell",
    taskId: TASK_ID,
    cwd: null,
    cols: 80,
    rows: 24,
  });
});

it("gives the terminal the paths of its task", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  openShellRoute();

  expect(
    await screen.findByRole("main", { name: "Task shell" }),
  ).toHaveAttribute("data-root", "/w/fix-login");
});

it("does not open again a shell that ended, and opens another when asked", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  openShellRoute();
  await screen.findByText("terminal");

  act(() => {
    first.exit({ code: 0, signal: null });
  });

  expect(await screen.findByRole("status")).toHaveTextContent(
    "The shell ended.",
  );
  expect(host.open).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Open a shell" }));
  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it.each([
  [{ code: 2, signal: null }, "The shell exited with code 2."],
  [{ code: null, signal: "SIGTERM" }, "The shell was stopped by a signal."],
])("says how the shell ended: %o", async (exit, line) => {
  const handle = fakeHandle("t1");
  host.open.mockResolvedValue(handle);
  openShellRoute();
  await screen.findByText("terminal");

  act(() => {
    handle.exit(exit);
  });

  expect(await screen.findByRole("status")).toHaveTextContent(line);
});

it("says the shell was lost when its port went away", async () => {
  const handle = fakeHandle("t1");
  host.open.mockResolvedValue(handle);
  openShellRoute();
  await screen.findByText("terminal");

  act(() => {
    handle.lose();
  });

  expect(
    await screen.findByRole("button", { name: "Open a shell" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("status")).not.toBeEmptyDOMElement();
});

it.each([
  [
    "SCRIPT.LAUNCH_NOT_PASSED",
    "The shell of this task opens once launch has passed.",
  ],
  ["TASK.OFF", "This task is off. Its worktree and branch are kept."],
])("says why the host refused the shell (%s)", async (code, text) => {
  host.open.mockRejectedValue(new ORPCError(code));

  openShellRoute();

  expect(await screen.findByText(text)).toHaveRole("status");
  expect(
    screen.getByRole("button", { name: "Open a shell" }),
  ).toBeInTheDocument();
});

it("opens the shell again on the next visit after the host refused it", async () => {
  host.open.mockRejectedValueOnce(new ORPCError("TERMINAL.LIMIT_REACHED"));
  host.open.mockResolvedValueOnce(fakeHandle("t1"));
  const leave = openShellRoute();
  expect(await screen.findByText("Too many terminals are open.")).toHaveRole(
    "status",
  );
  leave();

  openShellRoute();

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("does not open again on the next visit a shell the user exited", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  const leave = openShellRoute();
  await screen.findByText("terminal");
  act(() => {
    first.exit({ code: 0, signal: null });
  });
  await screen.findByRole("button", { name: "Open a shell" });
  leave();

  openShellRoute();

  expect(
    await screen.findByRole("button", { name: "Open a shell" }),
  ).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledOnce();
});

it("opens a new shell on the next visit when the last one was stopped by a signal", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  const leave = openShellRoute();
  await screen.findByText("terminal");
  act(() => {
    first.exit({ code: null, signal: "SIGTERM" });
  });
  await screen.findByRole("button", { name: "Open a shell" });
  leave();

  openShellRoute();

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("brings back the shell the last page left, rather than opening another", async () => {
  sessionStorage.setItem(
    "verdikt:terminal-ids",
    JSON.stringify([{ terminalId: "t1", place: TASK_ID }]),
  );
  host.attach.mockResolvedValue(fakeHandle("t1"));
  vi.resetModules();
  const newPage = await import("~/features/terminal/task-shell.container");
  await (
    await import("~/features/terminal/components/loaded-terminal-view")
  ).TERMINAL_VIEW.load();

  const { TerminalAttachContainer } =
    await import("~/features/terminal/terminal-attach.container");

  render(
    <QueryClientProvider client={new QueryClient()}>
      <TerminalAttachContainer />
    </QueryClientProvider>,
  );
  openShellRoute(newPage.TaskShellContainer);

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.attach).toHaveBeenCalledWith("t1");
  expect(host.open).not.toHaveBeenCalled();
});
