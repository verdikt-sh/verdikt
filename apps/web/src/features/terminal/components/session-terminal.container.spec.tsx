import { ORPCError } from "@orpc/client";
import type { Session, TaskList } from "@repo/sdk";
import type { TerminalExit, TerminalHandle } from "@repo/sdk/terminal-channel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import {
  flowRunQuery,
  stepsOfRunQuery,
  taskListQuery,
} from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  open: vi.fn<(options: unknown) => Promise<unknown>>(),
  attach: vi.fn<(terminalId: string) => Promise<unknown>>(),
  list: vi.fn<() => Promise<unknown>>(),
  find: vi.fn<() => Promise<unknown>>(),
  openInList: vi.fn<() => Promise<unknown>>(),
  lastScreen: vi.fn<(input: unknown) => Promise<unknown>>(),
  prepareStep: vi.fn<(input: unknown) => Promise<unknown>>(),
  trustStep: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    team: { pickUp: () => new Promise(() => undefined) },
    task: { list: () => host.list(), create: () => host.list() },
    session: {
      turn: () => host.list(),
      create: () => host.list(),
      lastScreen: (input: unknown) => host.lastScreen(input),
    },
    flow: {
      run: () => Promise.resolve(null),
      stepsOfRun: () => Promise.resolve(null),
      prepareStep: (input: unknown) => host.prepareStep(input),
      trustStep: (input: unknown) => host.trustStep(input),
    },
    flowSecret: { list: () => host.list(), set: () => host.list() },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      find: () => host.find(),
    },
    openIn: {
      list: () => host.openInList(),
      openFile: () => host.openInList(),
    },
  };
  return {
    openHostTerminal: (options: unknown) => host.open(options),
    attachHostTerminal: (terminalId: string) => host.attach(terminalId),
    hostPlatform: () => "darwin",
    hostConnectionStatus: () => "connected",
    onHostConnectionChange: () => () => undefined,
    orpc: createTanstackQueryUtils(client as never),
  };
});

const kept = vi.hoisted(() => ({
  show: vi.fn<(taking: { place: string; into: HTMLElement }) => () => void>(),
  grid: vi.fn<(place: string) => { cols: number; rows: number } | null>(),
  has: vi.fn<(place: string) => boolean>(),
  keepLast:
    vi.fn<
      (taking: { place: string; into: HTMLElement; screen: string }) => void
    >(),
  setAside: vi.fn<(asked: { place: string; terminalId: string }) => void>(),
  hasLast: vi.fn<(asked: { place: string; terminalId: string }) => boolean>(),
  forgetLast: vi.fn<(place: string) => void>(),
}));

const view = vi.hoisted(() => ({ drawn: (): void => undefined }));

vi.mock("~/features/terminal/lib/xterm-keep", () => ({
  showKeptXterm: (taking: { place: string; into: HTMLElement }) =>
    kept.show(taking),
  keptGrid: (place: string) => kept.grid(place),
  hasKeptXterm: (place: string) => kept.has(place),
  keepLastScreen: (taking: {
    place: string;
    into: HTMLElement;
    screen: string;
  }) => kept.keepLast(taking),
  lastPlaceOf: (place: string) => `${place}:last`,
  setLastAside: (asked: { place: string; terminalId: string }) => {
    kept.setAside(asked);
  },
  hasLast: (asked: { place: string; terminalId: string }) =>
    kept.hasLast(asked),
  forgetLast: (place: string) => {
    kept.forgetLast(place);
  },
}));

const font = vi.hoisted(() => ({ loaded: Promise.resolve() }));

vi.mock("~/features/terminal/components/terminal-view", () => ({
  get terminalFontLoaded() {
    return font.loaded;
  },
  TerminalView: ({
    label,
    keep,
    surface,
    paths,
    shiftEnter,
    onDrawn,
  }: {
    terminalId: string;
    label?: string;
    keep?: string;
    surface?: string;
    paths: { root: string | null };
    shiftEnter?: string;
    onDrawn?: () => void;
  }) => {
    view.drawn = () => onDrawn?.();
    return (
      <main
        aria-label={label}
        data-keep={keep}
        data-surface={surface}
        data-shift-enter={shiftEnter}
        data-root={paths.root ?? "none"}
      >
        terminal
      </main>
    );
  },
}));

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

const CLAUDE = {
  program: "agent",
  sessionId: SESSION_ID,
  taskId: null,
  cwd: null,
  cols: 80,
  rows: 24,
};

type FakeHandle = TerminalHandle & { exit(exit: TerminalExit): void };

function fakeHandle(terminalId: string): FakeHandle {
  const exits = new Set<(exit: TerminalExit) => void>();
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
    onLost: () => () => undefined,
    close: async () => undefined,
    exit(exit) {
      for (const listener of exits) listener(exit);
    },
  };
}

function listWith(
  state: Session["state"],
  status: Session["status"] = "idle",
): TaskList {
  return {
    tasks: [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions: [
          {
            id: SESSION_ID,
            title: "Write the tests",
            status,
            markedUnread: false,
            state,
            lastActiveAt: "2026-11-16T10:00:00.000Z",
            conversationMissing: false,
            agent: "claude",
          },
        ],
        repoName: "platform",
        branch: null,
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/w",
          failure: null,
        },
        state: "on",
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
}

beforeAll(async () => {
  await import("~/features/terminal/session-terminal.container");
  const { TERMINAL_VIEW } =
    await import("~/features/terminal/components/loaded-terminal-view");
  await TERMINAL_VIEW.load();
}, 60_000);

beforeEach(() => {
  sessionStorage.clear();
  vi.resetModules();
  host.open.mockReset();
  host.attach.mockReset();
  host.list.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.openInList.mockReset();
  host.openInList.mockReturnValue(new Promise(() => undefined));
  host.find.mockReset();
  host.find.mockResolvedValue({
    installation: {
      agent: "Claude",
      path: "/usr/local/bin/claude",
      version: "2.4.1",
    },
  });
  kept.show.mockReset();
  kept.show.mockReturnValue(() => undefined);
  kept.grid.mockReset();
  kept.grid.mockReturnValue(null);
  kept.has.mockReset();
  kept.has.mockReturnValue(false);
  kept.keepLast.mockReset();
  kept.setAside.mockReset();
  kept.hasLast.mockReset();
  kept.hasLast.mockReturnValue(false);
  kept.forgetLast.mockReset();
  font.loaded = Promise.resolve();
  host.lastScreen.mockReset();
  host.lastScreen.mockResolvedValue(null);
});

let leaveSessionRoute: () => void = () => undefined;

async function openSessionRoute(
  state: Session["state"],
  before: (queryClient: QueryClient) => void = () => undefined,
): Promise<QueryClient> {
  const { SessionTerminalContainer } =
    await import("~/features/terminal/session-terminal.container");
  const { TooltipProvider } = await import("~/components/ui/tooltip");
  await (
    await import("~/features/terminal/components/loaded-terminal-view")
  ).TERMINAL_VIEW.load();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, listWith(state));
  before(queryClient);
  const rootRoute = createRootRoute();
  const app = createRoute({ getParentRoute: () => rootRoute, id: "_app" });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      app.addChildren([
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/sessions/$sessionId",
          component: () => (
            <SessionTerminalContainer taskId={TASK_ID} sessionId={SESSION_ID} />
          ),
        }),
        createRoute({
          getParentRoute: () => app,
          path: "/tasks/$taskId/new-session",
        }),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/sessions/${SESSION_ID}`],
    }),
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  leaveSessionRoute = unmount;
  return queryClient;
}

it("opens the session's claude by its id alone when the session is on, and shows it", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));

  await openSessionRoute("on");

  expect(
    await screen.findByRole("main", { name: "Session" }),
  ).toHaveTextContent("terminal");
  expect(host.open).toHaveBeenCalledExactlyOnceWith(CLAUDE);
  expect(screen.getByRole("main", { name: "Session" })).toHaveAttribute(
    "data-keep",
    SESSION_ID,
  );
  expect(screen.getByRole("main", { name: "Session" })).toHaveAttribute(
    "data-surface",
    "page",
  );
});

it("tells the terminal to send ⇧↵ as the new line claude reads", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));

  await openSessionRoute("on");

  expect(await screen.findByRole("main", { name: "Session" })).toHaveAttribute(
    "data-shift-enter",
    "\u001B\r",
  );
});

it("gives the terminal the paths of its task", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  await openSessionRoute("on");

  expect(await screen.findByRole("main", { name: "Session" })).toHaveAttribute(
    "data-root",
    "/w",
  );
});

it("waits for the session to be created before it opens its claude", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  const { orpc } = await import("~/lib/host");
  const created = Promise.withResolvers<null>();
  const creating = (queryClient: QueryClient, id: string) =>
    void queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationKey: orpc.session.create.mutationKey(),
        mutationFn: async () => created.promise,
      })
      .execute({ id, taskId: TASK_ID });

  await openSessionRoute("on", (queryClient) => {
    creating(queryClient, SESSION_ID);
    creating(queryClient, "0190a4c0-0000-7000-9000-000000000002");
  });
  await act(async () => {
    await Promise.resolve();
  });
  expect(host.open).not.toHaveBeenCalled();

  await act(async () => {
    created.resolve(null);
    await created.promise;
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledExactlyOnceWith(CLAUDE);
});

it("opens its claude while another session is still being created", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  const { orpc } = await import("~/lib/host");

  await openSessionRoute("on", (queryClient) => {
    void queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationKey: orpc.session.create.mutationKey(),
        mutationFn: async () => new Promise(() => undefined),
      })
      .execute({ id: "0190a4c0-0000-7000-9000-000000000002" });
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledExactlyOnceWith(CLAUDE);
});

it("opens its claude while another session is slow to turn off, and waits for its own turn", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  const { orpc } = await import("~/lib/host");
  const turned = Promise.withResolvers<null>();
  const turning = (queryClient: QueryClient, sessionId: string) =>
    void queryClient
      .getMutationCache()
      .build(queryClient, {
        mutationKey: orpc.session.turn.mutationKey(),
        mutationFn: async () =>
          sessionId === SESSION_ID
            ? turned.promise
            : new Promise<null>(() => undefined),
      })
      .execute({ sessionId, taskId: TASK_ID });

  await openSessionRoute("on", (queryClient) => {
    turning(queryClient, SESSION_ID);
    turning(queryClient, "0190a4c0-0000-7000-9000-000000000002");
  });
  await act(() => Promise.resolve());
  expect(host.open).not.toHaveBeenCalled();
  await act(async () => {
    turned.resolve(null);
    await turned.promise;
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledExactlyOnceWith(CLAUDE);
});

it("leaves the last screen of a session that is off in place, dimmed and out of reach", async () => {
  kept.show.mockReturnValue(() => undefined);
  await openSessionRoute("off");

  await vi.waitFor(() => {
    expect(kept.show).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID }),
    );
  });
  const [taking] = kept.show.mock.calls[0] ?? [];
  expect(taking?.into).toHaveAttribute("inert");
  expect(taking?.into).toHaveAttribute("aria-hidden", "true");
  expect(host.open).not.toHaveBeenCalled();
});

it("shows the last screen the host kept of a session that is off when this page keeps none of it", async () => {
  host.lastScreen.mockResolvedValue({ screen: "Done." });
  await openSessionRoute("off");

  await vi.waitFor(() => {
    expect(kept.keepLast).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID, screen: "Done." }),
    );
  });
  expect(host.lastScreen).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  const [keeping] = kept.keepLast.mock.calls[0] ?? [];
  expect(keeping?.into).toHaveAttribute("inert");
  expect(kept.show).toHaveBeenLastCalledWith(
    expect.objectContaining({ place: SESSION_ID, into: keeping?.into }),
  );
});

it("writes the last screen the host kept only once the terminal font has loaded, so its glyphs are not drawn blank", async () => {
  await (
    await import("~/features/terminal/components/loaded-terminal-view")
  ).TERMINAL_VIEW.load();
  const fontLoads = Promise.withResolvers<undefined>();
  font.loaded = fontLoads.promise;
  host.lastScreen.mockResolvedValue({ screen: "Done." });
  await openSessionRoute("off");

  await vi.waitFor(() => {
    expect(host.lastScreen).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(kept.keepLast).not.toHaveBeenCalled();

  fontLoads.resolve(undefined);
  await vi.waitFor(() => {
    expect(kept.keepLast).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID, screen: "Done." }),
    );
  });
});

it("shows at once the screen this page keeps, though the host answered one too", async () => {
  kept.has.mockReturnValue(true);
  const { sessionScreenQuery } = await import("~/lib/host-queries");
  await openSessionRoute("off", (queryClient) => {
    queryClient.setQueryData(sessionScreenQuery(SESSION_ID).queryKey, () => ({
      screen: "Done.",
    }));
  });

  await vi.waitFor(() => {
    expect(kept.show).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID }),
    );
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(kept.keepLast).not.toHaveBeenCalled();
});

it("reads no last screen from the host for a session that is off whose screen this page keeps", async () => {
  kept.has.mockReturnValue(true);
  await openSessionRoute("off");

  await vi.waitFor(() => {
    expect(kept.show).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID }),
    );
  });
  expect(host.lastScreen).not.toHaveBeenCalled();
  expect(kept.keepLast).not.toHaveBeenCalled();
});

it("opens nothing for a session that is off, and opens it once it turns on", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  const queryClient = await openSessionRoute("off");
  await act(async () => {
    await Promise.resolve();
  });
  expect(host.open).not.toHaveBeenCalled();
  expect(screen.queryByRole("main")).not.toBeInTheDocument();

  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, listWith("on"));
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledExactlyOnceWith(CLAUDE);
});

it("opens again a session whose claude had ended by itself, once it is resumed", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  const queryClient = await openSessionRoute("on");
  await screen.findByText("terminal");

  act(() => {
    first.exit({ code: 0, signal: null });
  });
  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalled();
  });
  await act(async () => {
    queryClient.setQueryData(taskListQuery().queryKey, listWith("off"));
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(host.open).toHaveBeenCalledOnce();
  await act(async () => {
    queryClient.setQueryData(taskListQuery().queryKey, listWith("on"));
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("opens the claude the host started again by itself, though the session was never seen off", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  await openSessionRoute("on");
  await screen.findByText("terminal");
  act(() => {
    first.exit({ code: 0, signal: null });
  });
  await vi.waitFor(() => {
    expect(screen.queryByText("terminal")).not.toBeInTheDocument();
  });
  expect(host.open).toHaveBeenCalledOnce();

  const { useTerminalActions } =
    await import("~/features/terminal/stores/terminal");
  const { result } = renderHook(() => useTerminalActions());
  act(() => {
    result.current.forgetEnding(SESSION_ID);
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("opens again, once resumed, a session whose claude left cleanly when its task was turned off, though the screen was mounted anew", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  await openSessionRoute("on");
  await screen.findByText("terminal");
  act(() => {
    first.exit({ code: 0, signal: null });
  });
  leaveSessionRoute();

  await openSessionRoute("off");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  leaveSessionRoute();
  expect(host.open).toHaveBeenCalledOnce();
  await openSessionRoute("on");

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("opens a resumed claude at the size its kept screen already has, not at 80 by 24", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  kept.grid.mockImplementation((place) =>
    place === SESSION_ID ? { cols: 89, rows: 44 } : null,
  );
  const queryClient = await openSessionRoute("off");
  await act(async () => {
    await Promise.resolve();
  });

  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, listWith("on"));
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledExactlyOnceWith({
    ...CLAUDE,
    cols: 89,
    rows: 44,
  });
});

async function woken(): Promise<void> {
  const { startWaking } = await import("~/hooks/use-session-waking");
  startWaking(SESSION_ID);
}

async function isWaking(): Promise<boolean> {
  const { readSessionWaking } = await import("~/hooks/use-session-waking");
  return readSessionWaking(SESSION_ID);
}

it("keeps the last screen, dimmed, and says Waking while the claude of a session that was woken opens", async () => {
  host.open.mockReturnValue(new Promise(() => undefined));

  await woken();
  await openSessionRoute("on");

  expect(await screen.findByRole("status")).toHaveTextContent("Waking…");
  expect(kept.show).toHaveBeenCalledWith(
    expect.objectContaining({ place: SESSION_ID }),
  );
  expect(
    screen.queryByRole("status", { name: "Loading" }),
  ).not.toBeInTheDocument();
  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledExactlyOnceWith(CLAUDE);
  });
  expect(screen.getByRole("status")).toHaveTextContent("Waking…");
});

it("shows the last screen the host kept behind Waking when this page keeps none of it", async () => {
  host.open.mockReturnValue(new Promise(() => undefined));
  host.lastScreen.mockResolvedValue({ screen: "Done." });

  await woken();
  await openSessionRoute("on");

  await vi.waitFor(() => {
    expect(kept.keepLast).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID, screen: "Done." }),
    );
  });
});

it("covers the claude of a session that was woken with the last screen and Waking until it draws", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  await woken();
  await openSessionRoute("on");
  await screen.findByText("terminal");

  expect(screen.getByRole("status")).toHaveTextContent("Waking…");
  expect(kept.setAside).toHaveBeenCalledWith({
    place: SESSION_ID,
    terminalId: "t1",
  });
  expect(kept.show).toHaveBeenCalledWith(
    expect.objectContaining({ place: `${SESSION_ID}:last` }),
  );
  kept.forgetLast.mockClear();

  act(() => {
    view.drawn();
  });

  expect(screen.queryByText("Waking…")).not.toBeInTheDocument();
  expect(screen.getByText("terminal")).toBeInTheDocument();
  expect(kept.forgetLast).toHaveBeenCalledWith(SESSION_ID);
});

it("covers the claude of a woken session with the last screen the host kept when it opened before this page showed any", async () => {
  host.open.mockResolvedValue(fakeHandle("t1"));
  const answer = Promise.withResolvers<unknown>();
  host.lastScreen.mockReturnValue(answer.promise);
  await woken();
  await openSessionRoute("on");
  await screen.findByText("terminal");
  expect(kept.keepLast).not.toHaveBeenCalled();

  await act(async () => {
    answer.resolve({ screen: "Done." });
    await answer.promise;
  });

  await vi.waitFor(() => {
    expect(kept.keepLast).toHaveBeenCalledWith(
      expect.objectContaining({
        place: `${SESSION_ID}:last`,
        screen: "Done.",
      }),
    );
  });
  expect(screen.getByRole("status")).toHaveTextContent("Waking…");
});

it("ends the wake when the claude it started leaves before it draws", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValue(first);
  await woken();
  await openSessionRoute("on");
  await screen.findByText("terminal");
  expect(await isWaking()).toBe(true);

  act(() => {
    first.exit({ code: 1, signal: null });
  });

  await vi.waitFor(async () => {
    expect(await isWaking()).toBe(false);
  });
});

it("ends the wake once the claude it started draws, so a later claude of the session opens behind the spinner", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockReturnValueOnce(new Promise(() => undefined));
  await woken();
  await openSessionRoute("on");
  await screen.findByText("terminal");
  act(() => {
    view.drawn();
  });
  expect(await isWaking()).toBe(false);

  act(() => {
    first.exit({ code: null, signal: "SIGHUP" });
  });
  leaveSessionRoute();
  await openSessionRoute("on");

  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Waking…")).not.toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("shows the spinner, not Waking, while the first claude of a session nobody woke opens", async () => {
  host.open.mockReturnValue(new Promise(() => undefined));

  await openSessionRoute("on");

  expect(
    await screen.findByRole("status", { name: "Loading" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Waking…")).not.toBeInTheDocument();
});

it("opens a session that was woken though its claude had left cleanly while no screen showed it off", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValueOnce(first);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  await openSessionRoute("on");
  await screen.findByText("terminal");
  act(() => {
    first.exit({ code: 0, signal: null });
  });
  leaveSessionRoute();

  await woken();
  await openSessionRoute("on");

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it.each([
  { title: "is stopped", exit: { code: null, signal: "SIGHUP" } },
  { title: "leaves cleanly", exit: { code: 0, signal: null } },
])(
  "keeps a session woken while its former claude still ends Waking, and opens it once that one $title",
  async ({ exit }) => {
    const former = fakeHandle("t1");
    host.open.mockResolvedValueOnce(former);
    host.open.mockResolvedValueOnce(fakeHandle("t2"));
    await openSessionRoute("on");
    await screen.findByText("terminal");
    leaveSessionRoute();

    await woken();
    await openSessionRoute("on");
    expect(await screen.findByText("Waking…")).toBeInTheDocument();
    expect(screen.queryByText("terminal")).not.toBeInTheDocument();
    expect(host.open).toHaveBeenCalledOnce();
    act(() => {
      former.exit(exit);
    });

    expect(await screen.findByText("terminal")).toBeInTheDocument();
    expect(host.open).toHaveBeenCalledTimes(2);
  },
);

it("waits for the former claude too when the screen stayed mounted while the session was off", async () => {
  const former = fakeHandle("t1");
  host.open.mockResolvedValueOnce(former);
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  const queryClient = await openSessionRoute("on");
  await screen.findByText("terminal");
  act(() => {
    queryClient.setQueryData(taskListQuery().queryKey, listWith("off"));
  });

  await act(async () => {
    await woken();
    queryClient.setQueryData(taskListQuery().queryKey, listWith("on"));
  });
  expect(await screen.findByText("Waking…")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledOnce();
  act(() => {
    former.exit({ code: null, signal: "SIGTERM" });
  });

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(2);
});

it("opens no second claude for the same wake once the claude it started left by itself", async () => {
  const first = fakeHandle("t1");
  host.open.mockResolvedValue(first);
  await woken();
  await openSessionRoute("on");
  await screen.findByText("terminal");

  act(() => {
    first.exit({ code: 1, signal: null });
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  expect(host.open).toHaveBeenCalledOnce();
});

it("bars a session the host refused to open with the cause, above its last screen, with Retry and Start new conversation", async () => {
  host.open.mockRejectedValueOnce(
    new ORPCError("SESSION.ALREADY_RUNNING", {
      message: "SESSION.ALREADY_RUNNING",
    }),
  );
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  await woken();
  await openSessionRoute("on");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This session's agent is still running.",
  );
  expect(kept.show).toHaveBeenCalledWith(
    expect.objectContaining({ place: SESSION_ID }),
  );
  expect(screen.queryByText("Waking…")).not.toBeInTheDocument();
  expect(await isWaking()).toBe(false);
  expect(
    screen.getByRole("link", { name: "Start new conversation" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}/new-session`);
  expect(host.open).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));

  expect(await screen.findByText("terminal")).toBeInTheDocument();
});

it.each([
  ["shows no second Retry when the flow already tells why", "No sandbox.", 0],
  ["keeps its own Retry when the flow tells no reason", null, 1],
])("%s the step failed", async (_case, keepFailure, bars) => {
  host.open.mockRejectedValue(new Error("no sandbox"));
  const runId = "0190a4c0-0000-7000-a000-000000000001";
  await openSessionRoute("on", (queryClient) => {
    queryClient.setQueryData(flowRunQuery(SESSION_ID).queryKey, {
      runId,
      seq: 0,
      stepIndex: 0,
      status: "interrupted",
      stop: { kind: "failed" },
      steps: [{ kind: "skill", status: "failed" }],
      skipTo: null,
      conflict: null,
    } as never);
    queryClient.setQueryData(stepsOfRunQuery(runId).queryKey, {
      steps: [{ stepRuns: [{ seq: 0, status: "failed", keepFailure }] }],
    } as never);
  });

  await waitFor(() => {
    expect(kept.show).toHaveBeenCalled();
  });
  expect(screen.queryAllByRole("button", { name: "Retry" })).toHaveLength(bars);
});

it("asks to approve what an MCP server of a flow step runs when the host refused it, then starts the step", async () => {
  const question = {
    level: "project" as const,
    root: "/code/platform",
    script: "tools/issues.mjs",
    reason: "changed" as const,
    fingerprint: "f".repeat(64),
    content: "two\n",
    diff: null,
  };
  host.open.mockRejectedValueOnce(
    new ORPCError("FLOW_START.NOT_TRUSTED", {
      message: "FLOW_START.NOT_TRUSTED",
    }),
  );
  host.open.mockResolvedValueOnce(fakeHandle("t2"));
  host.prepareStep.mockResolvedValue({
    flow: "issues",
    refused: null,
    missing: [],
    missingAgents: [],
    secrets: [],
    tools: null,
    signIns: [],
    flowTrusts: [],
    questions: [question],
  });
  host.trustStep.mockResolvedValue({ trusted: 1 });
  await openSessionRoute("on");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "An MCP server of this step runs something you have not approved.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Review and start" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText("tools/issues.mjs")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledOnce();
  fireEvent.click(
    within(dialog).getByRole("button", { name: /^Trust and start/u }),
  );

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.trustStep).toHaveBeenCalledExactlyOnceWith({
    sessionId: SESSION_ID,
    questions: [question],
  });
});

it("tries again a session refused as still running once its status changes, and once per change", async () => {
  const refusal = new ORPCError("SESSION.ALREADY_RUNNING", {
    message: "SESSION.ALREADY_RUNNING",
  });
  host.open.mockRejectedValueOnce(refusal);
  host.open.mockRejectedValueOnce(refusal);
  host.open.mockResolvedValueOnce(fakeHandle("t3"));
  const queryClient = await openSessionRoute("on");
  await screen.findByRole("alert");
  expect(host.open).toHaveBeenCalledOnce();
  const turns = async (status: Session["status"]): Promise<void> => {
    await act(async () => {
      queryClient.setQueryData(
        taskListQuery().queryKey,
        listWith("on", status),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  };

  await turns("working");
  expect(host.open).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("alert")).toBeInTheDocument();

  await turns("unread");

  expect(await screen.findByText("terminal")).toBeInTheDocument();
  expect(host.open).toHaveBeenCalledTimes(3);
});

it("shows the last screen the host kept of an agent that cannot go on with its conversation, says so, and offers nothing that would start it again", async () => {
  host.open.mockRejectedValueOnce(
    new ORPCError("SESSION.CANNOT_RESUME", {
      message: "SESSION.CANNOT_RESUME",
    }),
  );
  host.lastScreen.mockResolvedValue({ screen: "Reviewed." });
  await openSessionRoute("on");

  expect(
    await screen.findByText(
      "This agent cannot go on with a conversation it started. Start a new session, or retry the step.",
    ),
  ).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(kept.keepLast).toHaveBeenCalledWith(
      expect.objectContaining({ place: SESSION_ID, screen: "Reviewed." }),
    );
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(
    screen.queryByText("The terminal could not open."),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Retry" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Start new conversation" }),
  ).not.toBeInTheDocument();
  expect(host.open).toHaveBeenCalledOnce();
});

it("reads the task list again, instead of offering to try again, when the host has no conversation left to resume", async () => {
  host.open.mockRejectedValueOnce(
    new ORPCError("SESSION.CONVERSATION_NOT_FOUND", {
      message: "SESSION.CONVERSATION_NOT_FOUND",
    }),
  );
  await openSessionRoute("on");

  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalled();
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Retry" }),
  ).not.toBeInTheDocument();
  expect(host.open).toHaveBeenCalledOnce();
});
