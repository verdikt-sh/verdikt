import type { MoveTaskInput, RenameTaskInput, TaskRun } from "@repo/sdk";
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
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { settleWithoutAct } from "~/__tests__/settle-without-act";
import { toolConversation } from "~/__tests__/tools";
import type { SessionRename } from "~/api/session-title.mutations";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import {
  readConversationsFolded,
  writeConversationsFolded,
} from "~/features/sidebar/lib/conversations-folded";
import { SidebarContainer } from "~/features/sidebar/sidebar.container";
import {
  type RowMenuPoint,
  useSidebarActions,
} from "~/features/sidebar/stores/sidebar";
import { useMoveRequest } from "~/hooks/use-move-request";
import { useSessionStatusActions } from "~/hooks/use-session-statuses";
import { takeWake } from "~/lib/session-wake";
import { rememberLastSession } from "~/lib/task-panels";
import {
  askTerminalOf,
  noteUserAt,
  userLeftTerminalOf,
} from "~/lib/terminal-focus";

const FIRST = "0190a4c0-0000-7000-8000-000000000001";
const SECOND = "0190a4c0-0000-7000-8000-000000000002";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";
const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const OTHER_SESSION = "0190a4c0-0000-7000-9000-000000000002";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  move: vi.fn<(input: unknown) => Promise<null>>(),
  find: vi.fn<() => Promise<unknown>>(),
  newer: vi.fn<() => Promise<unknown>>(),
  preferences: vi.fn<() => Promise<unknown>>(),
  server: vi.fn<() => Promise<unknown>>(),
  moveToOrganisation: vi.fn<(input: unknown) => Promise<unknown>>(),
  rename: vi.fn<(input: unknown) => Promise<null>>(),
  renameTask: vi.fn<(input: unknown) => Promise<null>>(),
  turnTask: vi.fn<(input: unknown) => Promise<null>>(),
  pinTask: vi.fn<(input: unknown) => Promise<null>>(),
  archive: vi.fn<(input: unknown) => Promise<null>>(),
  markUnread: vi.fn<(input: unknown) => Promise<null>>(),
  worktreePresence: vi.fn<(input: unknown) => Promise<unknown>>(),
  listUnread: vi.fn<() => Promise<unknown>>(),
  markAllRead: vi.fn<(input: unknown) => Promise<null>>(),
  taskRuns: vi.fn<() => Promise<unknown>>(),
  workflowPhases: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

function answer<Input>(
  spy: (input: Input) => Promise<unknown>,
): (input: Input) => Promise<never> {
  return (input) => spy(input) as Promise<never>;
}

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    comment: {
      listUnread: answer(() => host.listUnread()),
      markAllRead: answer(host.markAllRead),
    },
    task: {
      list: answer(() => host.list()),
      move: answer(host.move),
      moveToOrganisation: answer(host.moveToOrganisation),
      create: answer(host.move),
      rename: answer(host.renameTask),
      turn: answer(host.turnTask),
      archive: answer(host.archive),
      pin: answer(host.pinTask),
      unpin: answer(host.pinTask),
      worktreePresence: answer(host.worktreePresence),
    },
    session: {
      rename: answer(host.rename),
      turn: answer(host.turnTask),
      markUnread: answer(host.markUnread),
    },
    preference: { get: answer(() => host.preferences()) },
    server: { get: answer(() => host.server()) },
    agentProvider: { find: answer(() => host.find()) },
    release: { newer: answer(() => host.newer()) },
    flow: {
      taskRuns: answer(() => host.taskRuns()),
      workflowPhases: answer(host.workflowPhases),
    },
  });
});

vi.mock("~/features/sidebar/components/no-agent-notice", () => ({
  NoAgentNotice: () => <p>No coding agent found</p>,
}));

vi.mock("~/features/sidebar/components/task-tree", () => ({
  TaskTree: ({
    rows,
    onMove,
    onOpen,
    selected,
    renaming,
    onRenameStart,
    onRenameEnd,
    onRename,
    onSessionWake,
    onSessionOpen,
    onPhaseOpen,
    menu,
    onMenu,
    onTaskRename,
    onMarkUnread,
  }: {
    rows: readonly { key: string }[];
    onMove: (move: MoveTaskInput) => void;
    onOpen: (taskId: string) => void;
    selected: string | null;
    renaming: string | null;
    onRenameStart: (key: string) => void;
    onRenameEnd: (key: string) => void;
    onRename: (rename: SessionRename) => void;
    onSessionWake: (place: { taskId: string; sessionId: string }) => void;
    onSessionOpen: (place: { taskId: string; sessionId: string }) => void;
    onPhaseOpen: (place: {
      taskId: string;
      sessionId: string;
      phase: number;
    }) => void;
    menu: string | null;
    onMenu: (point: RowMenuPoint) => void;
    onTaskRename: (rename: RenameTaskInput) => void;
    onMarkUnread: (key: string) => void;
  }) => (
    <>
      <button
        type="button"
        onClick={() => {
          onMarkUnread(`task:${FIRST}`);
        }}
      >
        Press U on the first task
      </button>
      <button
        type="button"
        onClick={() => {
          onMarkUnread(`session:${FIRST}/${SESSION}`);
        }}
      >
        Press U on the session
      </button>
      <button
        type="button"
        onClick={() => {
          onMarkUnread(`new-session:${FIRST}`);
        }}
      >
        Press U on New session
      </button>
      <output aria-label="Menu row">{menu ?? "none"}</output>
      <button
        type="button"
        onClick={() => {
          onMenu({ key: `task:${FIRST}`, x: 40, y: 80 });
        }}
      >
        Right-click the first task
      </button>
      <button
        type="button"
        onClick={() => {
          onMenu({ key: `session:${FIRST}/${SESSION}`, x: 40, y: 100 });
        }}
      >
        Right-click the session
      </button>
      <button
        type="button"
        onClick={() => {
          onTaskRename({ taskId: FIRST, title: "Fix the signup" });
        }}
      >
        Rename the first task
      </button>
      <button
        type="button"
        onClick={() => {
          onSessionWake({ taskId: FIRST, sessionId: SESSION });
        }}
      >
        Wake the session
      </button>
      <button
        type="button"
        onClick={() => {
          onSessionOpen({ taskId: FIRST, sessionId: SESSION });
        }}
      >
        Open the session
      </button>
      <button
        type="button"
        onClick={() => {
          onPhaseOpen({ taskId: FIRST, sessionId: SESSION, phase: 1 });
        }}
      >
        Open the second phase
      </button>
      <output aria-label="Renamed row">{renaming ?? "none"}</output>
      <button
        type="button"
        onClick={() => {
          onRenameStart(`session:${FIRST}/${SESSION}`);
        }}
      >
        Start renaming the session
      </button>
      <button
        type="button"
        onClick={() => {
          onRename({ taskId: FIRST, sessionId: SESSION, title: "Safari" });
          onRenameEnd(`session:${FIRST}/${SESSION}`);
        }}
      >
        Rename the session
      </button>
      <output aria-label="Rows">{rows.map((row) => row.key).join(" ")}</output>
      <button
        type="button"
        onClick={() => {
          onOpen(SECOND);
        }}
      >
        Open the second task
      </button>
      <output aria-label="Selected row">{selected ?? "none"}</output>
      <button
        type="button"
        onClick={() => {
          onMove({ taskId: SECOND, beforeTaskId: FIRST });
        }}
      >
        Move the second task first
      </button>
    </>
  ),
}));

function session(
  id: string,
  {
    status = "idle",
    state = "on",
    lastActiveAt = "2026-11-16T10:00:00.000Z",
  } = {},
) {
  return {
    id,
    title: "Plan",
    status,
    markedUnread: false,
    state,
    lastActiveAt,
    conversationMissing: false,
    agent: "claude",
  };
}

function task(id: string, title: string) {
  return {
    id,
    title,
    orgId: null as string | null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: null,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: `/w/${id}`,
      failure: null,
    },
    state: "on",
  };
}

function firstTaskWith(...sessions: ReturnType<typeof session>[]) {
  return { ...task(FIRST, "First"), sessions };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(196);
  host.taskRuns.mockReset();
  host.taskRuns.mockResolvedValue({ runs: [] });
  host.workflowPhases.mockReset();
  host.workflowPhases.mockResolvedValue({ phases: [] });
  host.listUnread.mockReset();
  host.listUnread.mockResolvedValue({ threads: [] });
  host.markAllRead.mockReset();
  localStorage.clear();
  host.archive.mockReset();
  host.renameTask.mockReset();
  host.turnTask.mockReset();
  host.list.mockReset();
  host.move.mockReset();
  host.find.mockReset();
  host.find.mockReturnValue(new Promise(() => undefined));
  host.newer.mockReset();
  host.newer.mockResolvedValue(null);
  host.preferences.mockReset();
  host.preferences.mockResolvedValue({ currentOrganisation: null });
  host.server.mockReset();
  host.moveToOrganisation.mockReset();
  host.rename.mockReset();
  host.markUnread.mockReset();
  host.markUnread.mockResolvedValue(null);
  host.server.mockResolvedValue({ connections: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  takeWake(SESSION);
});

function inNorthwind(): void {
  connected(NORTHWIND);
  host.preferences.mockResolvedValue({ currentOrganisation: NORTHWIND });
}

function inPersonalWithNorthwind(): void {
  connected(null);
  host.preferences.mockResolvedValue({ currentOrganisation: null });
}

function connected(shown: string | null): void {
  host.server.mockResolvedValue({
    connections: [
      {
        orgId: NORTHWIND,
        organisation: { name: "Northwind" },
        account: { role: "admin" },
      },
    ],
    shown,
  });
}

function renderSidebar(probe?: ReactNode, path = "/") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <SidebarContainer footer={<footer>Northwind footer</footer>} />
        <ToasterMount />
        {probe}
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/" }),
      createRoute({ getParentRoute: () => rootRoute, path: "/new-task" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/work",
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/new-session",
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/sessions/$sessionId",
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId/",
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/board/tasks/$taskId",
        staticData: { memberTask: true },
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/flows/$flowId/edit",
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

it("says a refused move was not saved, with no action", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  host.move.mockRejectedValue(new Error("refused"));
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Move the second task first" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
});

it("renames the session the tree asks for, and ends the rename", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  host.rename.mockResolvedValue(null);
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Start renaming the session" }),
  );
  expect(screen.getByRole("status", { name: "Renamed row" })).toHaveTextContent(
    `session:${FIRST}/${SESSION}`,
  );
  fireEvent.click(screen.getByRole("button", { name: "Rename the session" }));

  await vi.waitFor(() => {
    expect(host.rename).toHaveBeenCalledWith({
      sessionId: SESSION,
      title: "Safari",
    });
  });
  expect(screen.getByRole("status", { name: "Renamed row" })).toHaveTextContent(
    "none",
  );
});

it("says a refused rename was not saved", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  host.rename.mockRejectedValue(new Error("refused"));
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Rename the session" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
});

it("asks for the wake of the session the tree wakes", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Wake the session" }),
  );

  expect(takeWake(SESSION)).toBe(true);
});

it("opens the session the tree asks for with Enter, and asks for its wake", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  const view = renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Open the session" }),
  );

  await vi.waitFor(() => {
    expect(view.state.location.pathname).toBe(
      `/tasks/${FIRST}/sessions/${SESSION}`,
    );
  });
  expect(takeWake(SESSION)).toBe(true);
});

const OFF_SESSION = {
  id: SESSION,
  title: "Plan",
  status: "idle",
  markedUnread: false,
  state: "off",
  lastActiveAt: "2026-11-16T10:00:00.000Z",
  conversationMissing: false,
};

it("drops the wake asked for a session once another row is selected", async () => {
  host.list.mockResolvedValue({
    tasks: [
      { ...task(FIRST, "First"), sessions: [OFF_SESSION] },
      task(SECOND, "Second"),
    ],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${FIRST}/sessions/${SESSION}`);
  fireEvent.click(
    await screen.findByRole("button", { name: "Wake the session" }),
  );

  fireEvent.click(screen.getByRole("button", { name: "Open the second task" }));

  await vi.waitFor(() => {
    expect(
      screen.getByRole("status", { name: "Selected row" }),
    ).toHaveTextContent(`task:${SECOND}`);
  });
  expect(takeWake(SESSION)).toBe(false);
});

it("keeps the wake asked for the session that stays selected", async () => {
  host.list.mockResolvedValue({
    tasks: [{ ...task(FIRST, "First"), sessions: [OFF_SESSION] }],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${FIRST}/sessions/${SESSION}`);
  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      `session:${FIRST}/${SESSION}`,
    );
  });

  fireEvent.click(screen.getByRole("button", { name: "Wake the session" }));
  await act(() => Promise.resolve());

  expect(takeWake(SESSION)).toBe(true);
});

it("asks for no wake when a session is only selected by the route", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${FIRST}/sessions/${SESSION}`);

  expect(
    await screen.findByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`session:${FIRST}/${SESSION}`);
  expect(takeWake(SESSION)).toBe(false);
});

it("selects the row of the task whose work is open", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${SECOND}/work`);

  expect(
    await screen.findByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`task:${SECOND}`);
});

function ArrowDownToTheSecondTask() {
  const actions = useSidebarActions();
  return (
    <button
      type="button"
      onClick={() => {
        actions.navigate({
          selected: `task:${SECOND}`,
          expand: null,
          collapse: null,
        });
      }}
    >
      Arrow down to the second task
    </button>
  );
}

it("selects the open task again when it is opened again after the keyboard moved away from it", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  const view = renderSidebar(
    <ArrowDownToTheSecondTask />,
    `/tasks/${FIRST}/work`,
  );
  await vi.waitFor(() => {
    expect(
      screen.getByRole("status", { name: "Selected row" }),
    ).toHaveTextContent(`task:${FIRST}`);
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Arrow down to the second task" }),
  );
  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`task:${SECOND}`);

  await act(() =>
    view.navigate({ to: "/tasks/$taskId/work", params: { taskId: FIRST } }),
  );

  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`task:${FIRST}`);
});

it("selects the row of the session that is open", async () => {
  const sessionId = "0190a4c0-0000-7000-9000-000000000002";
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${SECOND}/sessions/${sessionId}`);

  expect(
    await screen.findByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`session:${SECOND}/${sessionId}`);
});

it("selects no row once the open session is left for New task", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  const view = renderSidebar(undefined, `/tasks/${FIRST}/sessions/${SESSION}`);
  expect(
    await screen.findByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`session:${FIRST}/${SESSION}`);

  await act(async () => {
    await view.navigate({ to: "/new-task" });
  });

  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent("none");
});

it("selects and unfolds no row on a member's task, which is not one of mine", async () => {
  const theirs = "0190a4c0-0000-7000-8000-0000000000f1";
  host.list.mockResolvedValue({
    tasks: [{ ...task(FIRST, "First"), sessions: [session(SESSION)] }],
    flowConversations: [],
    toolConversations: [],
  });
  const view = renderSidebar(undefined, `/tasks/${FIRST}/sessions/${SESSION}`);
  expect(
    await screen.findByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`session:${FIRST}/${SESSION}`);

  await act(async () => {
    await view.navigate({
      to: "/board/tasks/$taskId",
      params: { taskId: theirs },
    });
  });

  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent("none");
  expect(screen.getByRole("status", { name: "Rows" })).not.toHaveTextContent(
    theirs,
  );
});

it("unfolds the task of a session the route opens from elsewhere, as a restore does", async () => {
  const restored = "0190a4c0-0000-7000-8000-000000000003";
  host.list.mockResolvedValue({
    tasks: [{ ...task(restored, "Restored"), sessions: [session(SESSION)] }],
    flowConversations: [],
    toolConversations: [],
  });
  const view = renderSidebar(undefined, "/new-task");
  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      `task:${restored}`,
    );
  });
  expect(screen.getByRole("status", { name: "Rows" })).not.toHaveTextContent(
    `session:${restored}/${SESSION}`,
  );

  await act(async () => {
    await view.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: restored, sessionId: SESSION },
    });
  });

  expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
    `session:${restored}/${SESSION}`,
  );
});

function FoldTheFirstTask() {
  const actions = useSidebarActions();
  return (
    <button
      type="button"
      onClick={() => {
        actions.navigate({
          selected: `task:${FIRST}`,
          expand: null,
          collapse: `task:${FIRST}`,
        });
      }}
    >
      Fold the first task
    </button>
  );
}

it.each([
  ["a document is opened in the right panel", { doc: "plan.md" }],
  ["the reader switches to Source", { dv: "source" as const }],
])(
  "keeps the task of the open session folded, its row selected, when %s",
  async (_, search) => {
    host.list.mockResolvedValue({
      tasks: [{ ...task(FIRST, "First"), sessions: [session(SESSION)] }],
      flowConversations: [],
      toolConversations: [],
    });
    const view = renderSidebar(
      <FoldTheFirstTask />,
      `/tasks/${FIRST}/sessions/${SESSION}`,
    );
    await vi.waitFor(() => {
      expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
        `session:${FIRST}/${SESSION}`,
      );
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Fold the first task" }),
    );

    await act(async () => {
      await view.navigate({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId: FIRST, sessionId: SESSION },
        search,
      });
    });

    expect(screen.getByRole("status", { name: "Rows" })).not.toHaveTextContent(
      `session:${FIRST}/${SESSION}`,
    );
    expect(
      screen.getByRole("status", { name: "Selected row" }),
    ).toHaveTextContent(`task:${FIRST}`);
  },
);

const RUN = "0190a4c0-0000-7000-a000-000000000001";
const FLOW_STEP = `step:${FIRST}/${RUN}/0`;

function runOverWithSubStep(): TaskRun {
  const step = {
    agent: null,
    workflow: null,
    seq: 0,
    stepId: "final",
    round: 0,
    looped: false,
    earlierSessionIds: [],
    kept: false,
    status: "success" as const,
    target: { kind: "step" as const, runId: RUN, seq: 0 },
    item: null,
    lane: null,
    workspace: "shared" as const,
    merge: null,
    join: null,
    resolving: null,
    variants: null,
    keepFailure: null,
    sub: null,
  };
  return {
    agent: "claude",
    taskId: FIRST,
    runId: RUN,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "success",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    outputs: [],
    steps: [
      {
        ...step,
        sub: {
          runId: "child",
          flowName: "final",
          status: "success",
          stop: null,
          paused: false,
          stepIndex: 0,
          stepCount: 1,
          steps: [
            {
              ...step,
              agent: "claude",
              stepId: "tell",
              target: { kind: "session", sessionId: OTHER_SESSION },
            },
          ],
        },
      },
    ],
  };
}

function FoldTheFlowStep() {
  const actions = useSidebarActions();
  return (
    <button
      type="button"
      onClick={() => {
        actions.navigate({
          selected: null,
          expand: null,
          collapse: FLOW_STEP,
        });
      }}
    >
      Fold the flow: step
    </button>
  );
}

it("unfolds the flow: step the user folded when the route opens one of its sub-steps", async () => {
  host.list.mockResolvedValue({
    tasks: [
      {
        ...task(FIRST, "First"),
        sessions: [session(SESSION), session(OTHER_SESSION)],
      },
    ],
    flowConversations: [],
    toolConversations: [],
  });
  host.taskRuns.mockResolvedValue({ runs: [runOverWithSubStep()] });
  const view = renderSidebar(<FoldTheFlowStep />, `/tasks/${FIRST}/work`);
  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      `task:${FIRST}`,
    );
  });
  fireEvent.click(screen.getByRole("button", { name: "Fold the flow: step" }));

  await act(async () => {
    await view.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: FIRST, sessionId: OTHER_SESSION },
    });
  });

  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      `session:${FIRST}/${OTHER_SESSION}`,
    );
  });
  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`session:${FIRST}/${OTHER_SESSION}`);
});

it("unfolds the task of an open New session and highlights no row, as the mockup does", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${SECOND}/new-session`);

  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      `new-session:${SECOND}`,
    );
  });
  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent("none");
});

it.each([
  ["New task", "/new-task"],
  ["the work of a task", `/tasks/${FIRST}/work`],
])(
  "opens the task the arrows reach in a new history entry from %s",
  async (_screen, path) => {
    host.list.mockResolvedValue({
      tasks: [task(FIRST, "First"), task(SECOND, "Second")],
      flowConversations: [],
      toolConversations: [],
    });
    const view = renderSidebar(undefined, path);

    fireEvent.click(
      await screen.findByRole("button", { name: "Open the second task" }),
    );

    await vi.waitFor(() => {
      expect(view.state.location.pathname).toBe(`/tasks/${SECOND}`);
    });
    expect(view.history.length).toBe(2);
    expect(
      await screen.findByRole("status", { name: "Selected row" }),
    ).toHaveTextContent(`task:${SECOND}`);
  },
);

it("replaces the history entry when a task view is already open", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  const view = renderSidebar(undefined, `/tasks/${FIRST}`);

  fireEvent.click(
    await screen.findByRole("button", { name: "Open the second task" }),
  );

  await vi.waitFor(() => {
    expect(view.state.location.pathname).toBe(`/tasks/${SECOND}`);
  });
  expect(view.history.length).toBe(1);
});

it("opens the view of the task the arrows reach even when it was last on a session, as a click does", async () => {
  host.list.mockResolvedValue({
    tasks: [
      task(FIRST, "First"),
      { ...task(SECOND, "Second"), sessions: [session(OTHER_SESSION)] },
    ],
    flowConversations: [],
    toolConversations: [],
  });
  rememberLastSession(SECOND, OTHER_SESSION);
  try {
    const view = renderSidebar(undefined, `/tasks/${FIRST}`);

    fireEvent.click(
      await screen.findByRole("button", { name: "Open the second task" }),
    );

    await vi.waitFor(() => {
      expect(view.state.location.pathname).toBe(`/tasks/${SECOND}`);
    });
  } finally {
    rememberLastSession(SECOND, null);
  }
});

it("says in a line that the tasks could not be loaded", async () => {
  host.list.mockRejectedValue(new Error("refused"));
  renderSidebar();

  expect(
    await screen.findByText("Tasks could not be loaded."),
  ).toBeInTheDocument();
});

it("greys New task out and shows the notice when Claude Code is not installed", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  host.find.mockResolvedValue({ installation: null });
  renderSidebar();

  expect(await screen.findByText("No coding agent found")).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "New task" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "New task" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

it("greys nothing out while the search has not answered", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  await vi.waitFor(() => {
    expect(host.find).toHaveBeenCalled();
  });
  expect(await screen.findByRole("link", { name: "New task" })).toHaveAttribute(
    "href",
    "/new-task",
  );
  expect(screen.queryByText("No coding agent found")).not.toBeInTheDocument();
});

it("greys nothing out when Claude Code is installed", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  host.find.mockResolvedValue({
    installation: {
      agent: "Claude",
      path: "/opt/homebrew/bin/claude",
      version: "2.4.1",
    },
  });
  renderSidebar();

  await vi.waitFor(() => {
    expect(host.find).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByRole("link", { name: "New task" })).not.toHaveAttribute(
    "aria-disabled",
  );
  expect(screen.queryByText("No coding agent found")).not.toBeInTheDocument();
});

it("tells of a newer release once the host has found one", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  host.newer.mockResolvedValue({
    version: "0.3.0",
    url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0",
    breaking: { changes: [], isComplete: true },
  });
  renderSidebar();

  expect(await screen.findByText("Verdikt 0.3.0 is out")).toBeInTheDocument();
});

it("tells of no release while none is newer", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  await vi.waitFor(() => {
    expect(host.newer).toHaveBeenCalled();
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByText(/^Verdikt .* is out$/)).not.toBeInTheDocument();
});

it("offers Board as a link in an organisation", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  inNorthwind();
  renderSidebar();

  expect(await screen.findByRole("link", { name: "Board" })).toHaveAttribute(
    "href",
    "/board",
  );
});

it("leaves Board out of Personal, even with an organisation connected", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  inPersonalWithNorthwind();
  renderSidebar();

  expect(await screen.findByLabelText("Rows")).toHaveTextContent(
    `task:${FIRST}`,
  );
  expect(screen.queryByText("Board")).not.toBeInTheDocument();
});

it("lists only the tasks of the space shown", async () => {
  host.list.mockResolvedValue({
    tasks: [
      task(FIRST, "First"),
      { ...task(SECOND, "Second"), orgId: NORTHWIND },
    ],
    flowConversations: [],
    toolConversations: [],
  });
  inNorthwind();
  renderSidebar();

  await vi.waitFor(() => {
    expect(screen.getByLabelText("Rows")).toHaveTextContent(`task:${SECOND}`);
  });
  expect(screen.getByLabelText("Rows")).not.toHaveTextContent(`task:${FIRST}`);
});

it("puts the foot it is given at the bottom of the sidebar", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  expect(await screen.findByText("Northwind footer")).toBeInTheDocument();
});

async function openTheSessionMenu() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Right-click the session" }),
  );
  return screen.findByRole("menu");
}

it("asks before it moves a Personal task to the organisation connected, from its menu", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  inPersonalWithNorthwind();
  const { result } = renderHook(() => useMoveRequest());
  renderSidebar();

  await openTheMenu();
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Move to Northwind" }),
  );

  await vi.waitFor(() => {
    expect(result.current).toMatchObject({
      taskId: FIRST,
      target: { orgId: NORTHWIND, name: "Northwind" },
    });
  });
  expect(host.moveToOrganisation).not.toHaveBeenCalled();
});

async function openTheMenu() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Right-click the first task" }),
  );
  return screen.findByRole("menu");
}

it("shows the menu of the first right-click as soon as its code is in, without the wait React puts on revealing suspended content", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();
  fireEvent.click(
    await screen.findByRole("button", { name: "Right-click the first task" }),
  );
  await import("~/features/sidebar/components/row-menu");

  await settleWithoutAct();

  expect(screen.getByRole("menu")).toBeVisible();
});

it("opens the menu of the row the tree aims at, without selecting it", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${SECOND}`);

  const menu = await openTheMenu();

  expect(
    screen.getAllByRole("menuitem").map((item) => item.textContent),
  ).toEqual(["Turn off", "Pin", "Rename", "Mark comments as read", "Archive"]);
  expect(screen.getByRole("status", { name: "Menu row" })).toHaveTextContent(
    `task:${FIRST}`,
  );
  expect(
    screen.getByRole("status", { name: "Selected row" }),
  ).toHaveTextContent(`task:${SECOND}`);
  fireEvent.keyDown(menu, { key: "Escape" });
  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Menu row" })).toHaveTextContent(
      "none",
    );
  });
});

it("offers to turn off or remove a picked-up task from its row", async () => {
  host.list.mockResolvedValue({
    tasks: [
      {
        ...task(FIRST, "First"),
        pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
      },
    ],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();
  fireEvent.click(
    await screen.findByRole("button", { name: "Right-click the first task" }),
  );

  const menu = await screen.findByRole("menu");

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Turn off", "Mark comments as read", "Remove from sidebar"]);
});

it("turns the task the menu aims at off, where the user is", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  host.turnTask.mockResolvedValue(null);
  const view = renderSidebar(undefined, `/tasks/${SECOND}`);
  await openTheMenu();

  fireEvent.click(screen.getByRole("menuitem", { name: "Turn off" }));

  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({
      taskId: FIRST,
      state: "off",
    });
  });
  expect(view.state.location.pathname).toBe(`/tasks/${SECOND}`);
});

it("marks every comment of the task the menu aims at read, once it has unread ones", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  host.listUnread.mockResolvedValue({
    threads: [
      {
        threadId: "0190a4c0-0000-7000-8000-0000000000e1",
        taskId: FIRST,
        path: "plan.md",
        unread: 2,
        firstUnreadId: "0190a4c0-0000-7000-8000-0000000000e2",
      },
    ],
  });
  host.markAllRead.mockResolvedValue(null);
  renderSidebar(undefined, `/tasks/${SECOND}`);
  await vi.waitFor(() => {
    expect(host.listUnread).toHaveBeenCalled();
  });
  await openTheMenu();
  const item = screen.getByRole("menuitem", { name: "Mark comments as read" });
  await vi.waitFor(() => {
    expect(item).not.toHaveAttribute("aria-disabled");
  });

  fireEvent.click(item);

  await vi.waitFor(() => {
    expect(host.markAllRead).toHaveBeenCalledWith({
      taskId: FIRST,
      path: null,
    });
  });
});

it("pins the task the menu aims at, where the user is", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  host.pinTask.mockResolvedValue(null);
  const view = renderSidebar(undefined, `/tasks/${SECOND}`);
  await openTheMenu();

  fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));

  await vi.waitFor(() => {
    expect(host.pinTask).toHaveBeenCalledWith({ taskId: FIRST });
  });
  expect(view.state.location.pathname).toBe(`/tasks/${SECOND}`);
});

it("greys the menu's Turn on out when Claude Code is not installed, as the task header does", async () => {
  host.list.mockResolvedValue({
    tasks: [{ ...task(FIRST, "First"), state: "off" }],
    flowConversations: [],
    toolConversations: [],
  });
  host.find.mockResolvedValue({ installation: null });
  renderSidebar();
  expect(await screen.findByText("No coding agent found")).toBeInTheDocument();
  await openTheMenu();

  const turnOn = screen.getByRole("menuitem", { name: "Turn on" });
  fireEvent.click(turnOn);

  expect(turnOn).toHaveAttribute("aria-disabled", "true");
  expect(host.turnTask).not.toHaveBeenCalled();
});

it("opens the rename field of the row the menu's Rename aims at", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();
  await openTheMenu();

  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));

  expect(screen.getByRole("status", { name: "Renamed row" })).toHaveTextContent(
    `task:${FIRST}`,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start renaming the session" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Rename the session" }));
});

it("renames the task the tree asks for, and says when it was not saved", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  host.renameTask.mockRejectedValue(new Error("refused"));
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Rename the first task" }),
  );

  await vi.waitFor(() => {
    expect(host.renameTask).toHaveBeenCalledWith({
      taskId: FIRST,
      title: "Fix the signup",
    });
  });
  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
});

it.each(["idle", "working", "needs-input", "failed"] as const)(
  "marks unread, on U, the %s session of the row the tree has selected",
  async (status) => {
    host.list.mockResolvedValue({
      tasks: [firstTaskWith(session(SESSION, { status }))],
      flowConversations: [],
      toolConversations: [],
    });
    renderSidebar();

    fireEvent.click(
      await screen.findByRole("button", { name: "Press U on the session" }),
    );

    await vi.waitFor(() => {
      expect(host.markUnread).toHaveBeenCalledWith({ sessionId: SESSION });
    });
  },
);

it("marks unread, on U, a session that is off", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION, { state: "off" }))],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Press U on the session" }),
  );

  await vi.waitFor(() => {
    expect(host.markUnread).toHaveBeenCalledWith({ sessionId: SESSION });
  });
});

it("marks nothing on U on a task, even when the page shows one of its sessions", async () => {
  host.list.mockResolvedValue({
    tasks: [
      firstTaskWith(
        session(SESSION, { lastActiveAt: "2026-11-16T11:00:00.000Z" }),
        session(OTHER_SESSION),
      ),
    ],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${FIRST}/sessions/${OTHER_SESSION}`);

  fireEvent.click(
    await screen.findByRole("button", { name: "Press U on the first task" }),
  );

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(host.markUnread).not.toHaveBeenCalled();
});

it("marks nothing on U where Mark as unread is greyed out, or on a row with no session", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION, { status: "unread" }))],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Press U on the session" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Press U on the first task" }),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Press U on New session" }),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(host.markUnread).not.toHaveBeenCalled();
});

it("reads the status the session shows, a working session marked unread included, not the one the list was loaded with", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION))],
    flowConversations: [],
    toolConversations: [],
  });
  const statuses = renderHook(() => useSessionStatusActions()).result.current;
  act(() => {
    statuses.apply([
      {
        sessionId: SESSION,
        status: "working",
        markedUnread: true,
        silent: false,
      },
    ]);
  });
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Press U on the session" }),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(host.markUnread).not.toHaveBeenCalled();
  act(() => {
    statuses.replace([]);
  });
});

it("says a refused Mark as unread was not saved", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION))],
    flowConversations: [],
    toolConversations: [],
  });
  host.markUnread.mockRejectedValue(new Error("refused"));
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", { name: "Press U on the session" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
});

it("marks unread on U in the menu what U on the tree would, then closes the menu", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION))],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();
  const menu = await openTheSessionMenu();

  fireEvent.keyDown(menu, { key: "u", code: "KeyU" });

  await vi.waitFor(() => {
    expect(host.markUnread).toHaveBeenCalledWith({ sessionId: SESSION });
  });
  await vi.waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  expect(screen.getByRole("status", { name: "Menu row" })).toHaveTextContent(
    "none",
  );
});

it("keeps the menu open on U where Mark as unread is greyed out, and marks nothing", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION, { status: "unread" }))],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();
  const menu = await openTheSessionMenu();

  fireEvent.keyDown(menu, { key: "u", code: "KeyU" });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(host.markUnread).not.toHaveBeenCalled();
  expect(screen.getByRole("menu")).toBeInTheDocument();
});

it("reads no worktree's presence to show the tasks", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First"), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar(undefined, `/tasks/${FIRST}/`);

  expect(
    await screen.findByRole("button", { name: "Move the second task first" }),
  ).toBeInTheDocument();
  await act(() => Promise.resolve());

  expect(host.worktreePresence).not.toHaveBeenCalled();
});

function runAtItsWorkflow(): TaskRun {
  return {
    agent: "claude",
    taskId: FIRST,
    runId: RUN,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "running",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    outputs: [],
    steps: [
      {
        agent: "claude",
        workflow: "ship-deep",
        seq: 0,
        stepId: "deep",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "running",
        target: { kind: "session", sessionId: SESSION },
        item: null,
        sub: null,
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
      },
    ],
  };
}

it("lists the phases of a running workflow step under its session, and opens a phase with ?phase=", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION))],
    flowConversations: [],
    toolConversations: [],
  });
  host.taskRuns.mockResolvedValue({ runs: [runAtItsWorkflow()] });
  host.workflowPhases.mockResolvedValue({
    phases: [
      { index: 0, title: "Explore", status: "done", agents: [] },
      { index: 1, title: "Verify", status: "running", agents: [] },
    ],
  });
  const view = renderSidebar(undefined, `/tasks/${FIRST}/work`);
  const verify = `phase:${FIRST}/${SESSION}/1`;

  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      verify,
    );
  });
  expect(host.workflowPhases).toHaveBeenCalledWith({ runId: RUN, seq: 0 });

  fireEvent.click(
    screen.getByRole("button", { name: "Open the second phase" }),
  );

  await vi.waitFor(() => {
    expect(view.state.location.pathname).toBe(
      `/tasks/${FIRST}/sessions/${SESSION}`,
    );
  });
  expect(view.state.location.search).toEqual({ phase: 1 });
  await vi.waitFor(() => {
    expect(
      screen.getByRole("status", { name: "Selected row" }),
    ).toHaveTextContent(verify);
  });
});

it("keeps the run of a task on screen while the tasks change order, without reading the runs again", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION)), task(SECOND, "Second")],
    flowConversations: [],
    toolConversations: [],
  });
  host.taskRuns.mockResolvedValueOnce({ runs: [runAtItsWorkflow()] });
  host.taskRuns.mockReturnValue(new Promise(() => undefined));
  host.move.mockReturnValue(new Promise(() => undefined));
  renderSidebar(undefined, `/tasks/${FIRST}/work`);
  const rows = screen.getByRole.bind(screen, "status", { name: "Rows" });
  await vi.waitFor(() => {
    expect(rows()).toHaveTextContent(`run:${FIRST}/${RUN}`);
  });

  fireEvent.click(
    screen.getByRole("button", { name: "Move the second task first" }),
  );

  await vi.waitFor(() => {
    expect(rows()).toHaveTextContent(
      new RegExp(`task:${SECOND}.*task:${FIRST}`, "u"),
    );
  });
  expect(rows()).toHaveTextContent(`run:${FIRST}/${RUN}`);
  expect(host.taskRuns).toHaveBeenCalledOnce();
});

function FoldTheWorkflowSession() {
  const actions = useSidebarActions();
  return (
    <button
      type="button"
      onClick={() => {
        actions.navigate({
          selected: null,
          expand: null,
          collapse: `session:${FIRST}/${SESSION}`,
        });
      }}
    >
      Fold the workflow session
    </button>
  );
}

it("unfolds the workflow session the user folded when the route opens one of its phases", async () => {
  host.list.mockResolvedValue({
    tasks: [firstTaskWith(session(SESSION))],
    flowConversations: [],
    toolConversations: [],
  });
  host.taskRuns.mockResolvedValue({ runs: [runAtItsWorkflow()] });
  host.workflowPhases.mockResolvedValue({
    phases: [{ index: 0, title: "Explore", status: "running", agents: [] }],
  });
  const view = renderSidebar(
    <FoldTheWorkflowSession />,
    `/tasks/${FIRST}/work`,
  );
  const explore = `phase:${FIRST}/${SESSION}/0`;
  await vi.waitFor(() => {
    expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
      explore,
    );
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Fold the workflow session" }),
  );
  expect(screen.getByRole("status", { name: "Rows" })).not.toHaveTextContent(
    explore,
  );

  await act(async () => {
    await view.navigate({
      to: "/tasks/$taskId/sessions/$sessionId",
      params: { taskId: FIRST, sessionId: SESSION },
      search: { phase: 0 },
    });
  });

  await vi.waitFor(() => {
    expect(
      screen.getByRole("status", { name: "Selected row" }),
    ).toHaveTextContent(explore);
  });
  expect(screen.getByRole("status", { name: "Rows" })).toHaveTextContent(
    explore,
  );
});

const TALK = "0190a4c0-0000-7000-8000-000000000003";
const TALK_SESSION = "0190a4c0-0000-7000-9000-000000000003";
const SHIP = "project:/code/platform:ship";

function conversation(status = "idle") {
  return {
    task: {
      ...task(TALK, "Change /ship"),
      sessions: [session(TALK_SESSION, { status })],
    },
    sessionId: TALK_SESSION,
    flowId: SHIP,
    flowName: "ship",
    level: "project",
    path: ".verdikt/flows/ship.yaml",
    request: "add a judge step",
    purpose: "change",
    written: true,
    startedAt: "2026-12-01T10:00:00.000Z",
  };
}

it("lists the flow conversations in their own section, out of the tasks, and folds it", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    toolConversations: [],
    flowConversations: [conversation()],
  });
  renderSidebar();

  const section = await screen.findByRole("region", {
    name: "Flow conversations",
  });
  expect(within(section).getByRole("link")).toHaveTextContent(
    "/shipadd a judge step",
  );
  expect(screen.getByLabelText("Rows")).toHaveTextContent(`task:${FIRST}`);
  expect(screen.getByLabelText("Rows")).not.toHaveTextContent(TALK);

  const header = within(section).getByRole("button", {
    name: /^Flow conversations/u,
  });
  fireEvent.click(header);
  expect(header).toHaveAttribute("aria-expanded", "false");
  expect(within(section).queryByRole("link")).not.toBeInTheDocument();
});

it("asks for the terminal of the flow conversation the user opens again", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    flowConversations: [conversation()],
  });
  renderSidebar();
  const section = await screen.findByRole("region", {
    name: "Flow conversations",
  });
  askTerminalOf(TALK_SESSION);
  noteUserAt("elsewhere");

  fireEvent.click(within(section).getByRole("link"));

  expect(userLeftTerminalOf(TALK_SESSION)).toBe(false);
});

it("keeps the flow conversations folded once the window reloads", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    flowConversations: [conversation()],
  });
  writeConversationsFolded("flow", true);
  renderSidebar();

  const header = await screen.findByRole("button", {
    name: /^Flow conversations/u,
  });
  expect(header).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(header);
  expect(header).toHaveAttribute("aria-expanded", "true");
  expect(readConversationsFolded("flow")).toBe(false);
});

it.each([
  { status: "needs-input", shown: "Needs you" },
  { status: "working", shown: "An agent is working on a flow" },
])(
  "says a folded conversation is $status, and only while it is folded",
  async ({ status, shown }) => {
    host.list.mockResolvedValue({
      tasks: [],
      toolConversations: [],
      flowConversations: [conversation(status)],
    });
    renderSidebar();
    const header = await screen.findByRole("button", {
      name: /^Flow conversations/u,
    });
    expect(header).not.toHaveAccessibleName(new RegExp(shown, "u"));

    fireEvent.click(header);
    expect(header).toHaveAccessibleName(new RegExp(shown, "u"));
  },
);

it("archives a conversation from its row, and says where it went", async () => {
  host.list.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    flowConversations: [conversation()],
  });
  host.archive.mockResolvedValue(null);
  renderSidebar();

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Archive the conversation on /ship",
    }),
  );

  await vi.waitFor(() => {
    expect(host.archive).toHaveBeenCalledWith({ taskId: TALK });
  });
  expect(
    await screen.findByText("/ship · add a judge step · find it in Archived"),
  ).toBeInTheDocument();
});

it("lists the tool conversations in a group of their own, and archives one from its row", async () => {
  const talk = toolConversation();
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [conversation()],
    toolConversations: [talk],
  });
  host.archive.mockResolvedValue(null);
  renderSidebar();

  const section = await screen.findByRole("region", {
    name: "Tool conversations",
  });
  const row = within(section).getByRole("link");
  expect(row).toHaveTextContent("clients/addAdd a limit option");
  expect(row).toHaveAttribute(
    "href",
    expect.stringMatching(
      new RegExp(`^/flows/tools/edit/clients/add.*${talk.task.id}`, "u"),
    ),
  );
  expect(screen.getByLabelText("Rows")).not.toHaveTextContent(talk.task.id);

  fireEvent.click(
    within(section).getByRole("button", {
      name: "Archive the conversation on clients/add",
    }),
  );
  await vi.waitFor(() => {
    expect(host.archive).toHaveBeenCalledWith({ taskId: talk.task.id });
  });
  expect(
    await screen.findByText("clients/add · Add a limit option"),
  ).toBeInTheDocument();
});

it("mounts only the flow conversations it shows, and the open one", async () => {
  const [first] = [conversation()];
  host.list.mockResolvedValue({
    tasks: [],
    toolConversations: [],
    flowConversations: Array.from({ length: 300 }, (_, index) => ({
      ...first,
      task: { ...first.task, id: `talk-${String(index)}` },
    })),
  });
  renderSidebar();

  const section = await screen.findByRole("region", {
    name: "Flow conversations",
  });
  expect(within(section).getByText("300")).toBeInTheDocument();
  expect(within(section).getAllByRole("link").length).toBeLessThan(60);
});

it("shows no section without a flow conversation", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    flowConversations: [],
    toolConversations: [],
  });
  renderSidebar();

  await screen.findByLabelText("Rows");
  expect(
    screen.queryByRole("region", { name: "Flow conversations" }),
  ).not.toBeInTheDocument();
});

it("marks a conversation with something new, and opens it on the page of its flow", async () => {
  host.list.mockResolvedValue({
    tasks: [task(FIRST, "First")],
    toolConversations: [],
    flowConversations: [conversation("unread")],
  });
  renderSidebar();

  const row = await screen.findByRole("link", { name: /\/ship/u });
  expect(row).toHaveAttribute("data-bold", "true");
  expect(within(row).getByRole("img")).toHaveAccessibleName(/unread|new/iu);
  expect(row).toHaveAttribute(
    "href",
    `/flows/${encodeURIComponent(SHIP)}/edit?conversation=${TALK}`,
  );
  fireEvent.click(row);

  expect(takeWake(TALK_SESSION)).toBe(true);
});
