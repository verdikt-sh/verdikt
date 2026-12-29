import type { Session, Task, UnreadComments } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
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
import { beforeEach, expect, it, vi } from "vitest";

import type * as TooltipModule from "~/components/ui/tooltip";
import type * as Component from "~/features/sidebar/components/task-row";
import { toTreeRows } from "~/features/sidebar/lib/tree-rows";
import type * as SessionStatuses from "~/hooks/use-session-statuses";
import type * as TaskPanels from "~/lib/task-panels";

const host = vi.hoisted(() => ({
  listUnread: vi.fn<() => Promise<UnreadComments>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ comment: { listUnread: host.listUnread } });
});

let TaskRow: typeof Component.TaskRow;
let TooltipProvider: typeof TooltipModule.TooltipProvider;
let hooks: typeof SessionStatuses;
let memory: typeof TaskPanels;

beforeEach(async () => {
  host.listUnread.mockReset();
  host.listUnread.mockResolvedValue({ threads: [] });
  localStorage.clear();
  vi.resetModules();
  ({ TaskRow } = await import("~/features/sidebar/components/task-row"));
  ({ TooltipProvider } = await import("~/components/ui/tooltip"));
  hooks = await import("~/hooks/use-session-statuses");
  memory = await import("~/lib/task-panels");
});

const TASK_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const SESSION_ID = "0190a4c0-0000-7000-9000-0000000000aa";

type Renaming = {
  renaming: boolean;
  onRename: (title: string) => void;
  onRenameEnd: () => void;
};

const NOT_RENAMING: Renaming = {
  renaming: false,
  onRename: () => undefined,
  onRenameEnd: () => undefined,
};

function session(status: Session["status"]): Session {
  return {
    id: SESSION_ID,
    title: "Write the tests",
    status,
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function renderRow(
  worktree: Task["worktree"],
  {
    state = "on",
    sessions = [],
    renaming = NOT_RENAMING,
    pickedUp = null,
    stepsWaiting = 0,
    past = [],
    notSent = false,
  }: Pick<Partial<Task>, "state" | "sessions" | "pickedUp"> & {
    renaming?: Renaming;
    stepsWaiting?: number;
    past?: readonly string[];
    notSent?: boolean;
  } = {},
): void {
  const [, row] = toTreeRows(
    [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp,
        sessions,
        repoName: "platform",
        branch: null,
        worktree,
        state,
      },
    ],
    { expanded: new Set() },
  );
  if (row?.kind !== "task") throw new Error("no task row");
  row.steps = { ...row.steps, steps: stepsWaiting, past };
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <div role="tree">
          <TaskRow
            row={row}
            notSent={notSent}
            selected={false}
            dragging={false}
            drop={null}
            menu={false}
            renaming={renaming.renaming}
            onRename={renaming.onRename}
            onRenameEnd={renaming.onRenameEnd}
          />
        </div>
      </TooltipProvider>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

it("says in its name that something of the task is not sent, with a mark", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { notSent: true },
  );

  const row = await screen.findByRole("treeitem", {
    name: "Fix the login, Something here is not sent",
  });
  expect(row.innerHTML).toContain("lucide-cloud-off");
});

it("marks a task whose worktree failed like one that needs you, and says why in its name", async () => {
  renderRow({
    kind: "worktree",
    status: "failed",
    path: null,
    failure: "base-missing",
  });

  const row = await screen.findByRole("treeitem", {
    name: "Fix the login, worktree failed",
  });
  expect(row).toHaveAttribute("data-needs-you", "true");
  expect(screen.getByRole("img", { name: "Needs you" })).toHaveAttribute(
    "title",
    "The worktree of this task could not be created",
  );
});

it("names a task whose worktree is being created by its title alone, with no mark", async () => {
  renderRow({
    kind: "worktree",
    status: "creating",
    path: null,
    failure: null,
  });

  expect(
    await screen.findByRole("treeitem", { name: "Fix the login" }),
  ).not.toHaveAttribute("data-needs-you");
  expect(
    screen.queryByRole("img", { name: "Needs you" }),
  ).not.toBeInTheDocument();
});

it("says in its name that a task works in the checkout", async () => {
  renderRow({
    kind: "checkout",
    status: "ready",
    path: "/code/app",
    failure: null,
  });

  expect(
    await screen.findByRole("treeitem", {
      name: "Fix the login, in your checkout",
    }),
  ).toBeInTheDocument();
});

it("links its title to the task's view, out of the tab order and not draggable, while the row drags", async () => {
  renderRow({
    kind: "worktree",
    status: "creating",
    path: null,
    failure: null,
  });

  const row = await screen.findByRole("treeitem", { name: "Fix the login" });
  const link = within(row).getByRole("link", { name: "Fix the login" });
  expect(link).toHaveAttribute("href", `/tasks/${TASK_ID}`);
  expect(link).toHaveAttribute("tabindex", "-1");
  expect(link).toHaveAttribute("draggable", "false");
  expect(row).toHaveAttribute("draggable", "true");
  expect(link).toHaveTextContent(/^Fix the login$/);
});

it("links its title to the task's view even when the task was last on a session", async () => {
  memory.rememberLastSession(TASK_ID, SESSION_ID);
  renderRow(
    {
      kind: "worktree",
      status: "ready",
      path: "/work/fix-the-login",
      failure: null,
    },
    { sessions: [session("unread")] },
  );

  const row = await screen.findByRole("treeitem", { name: /^Fix the login/ });
  expect(
    within(row).getByRole("link", { name: "Fix the login" }),
  ).toHaveAttribute("href", `/tasks/${TASK_ID}`);
});

it("names a task that is off as such, and marks its row off", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { state: "off" },
  );

  const row = await screen.findByRole("treeitem", {
    name: "Fix the login, off",
  });
  expect(row).toHaveAttribute("data-off", "true");
  expect(row).toHaveAttribute("data-dim", "true");
  expect(within(row).getByRole("link")).toHaveTextContent(/^Fix the login$/);
  expect(within(row).getByText("off")).toHaveAttribute("aria-hidden", "true");
  expect(row).toHaveTextContent(/^Fix the login off$/u);
  expect(within(row).queryByRole("button")).not.toBeInTheDocument();
});

it("does not mark a task that is on as off", async () => {
  renderRow({ kind: "worktree", status: "ready", path: "/w", failure: null });

  const row = await screen.findByRole("treeitem", { name: "Fix the login" });
  expect(row).not.toHaveAttribute("data-off");
  expect(row).not.toHaveAttribute("data-dim");
  expect(within(row).queryByText("off")).not.toBeInTheDocument();
});

it("does not let a picked up task drag, nor show its grip", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" } },
  );

  const row = await screen.findByRole("treeitem", { name: "Fix the login" });
  expect(row).toHaveAttribute("draggable", "false");
  expect(row.innerHTML).not.toContain("lucide-grip-vertical");
});

it("shows who created a picked up task by their initial", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" } },
  );

  const row = await screen.findByRole("treeitem", { name: "Fix the login" });
  const creator = within(row).getByRole("img", {
    name: "Created by Léa Moreau",
  });
  expect(creator).toHaveAttribute("title", "Created by Léa Moreau");
  expect(creator).toHaveTextContent(/^L$/u);
});

it.each([
  ["archived", "archived"],
  ["gone", "removed"],
] as const)(
  "marks a picked up task whose member task is %s as %s rather than off",
  async (memberTaskState, word) => {
    renderRow(
      { kind: "worktree", status: "ready", path: "/w", failure: null },
      {
        state: "off",
        pickedUp: { memberName: "Léa Moreau", memberTaskState },
      },
    );

    const row = await screen.findByRole("treeitem", {
      name: `Fix the login, ${word}`,
    });
    expect(row).toHaveAttribute("data-dim", "true");
    expect(within(row).getByText(word)).toBeInTheDocument();
    expect(within(row).queryByText("off")).not.toBeInTheDocument();
  },
);

it("shows no creator on a task of mine", async () => {
  renderRow({ kind: "worktree", status: "ready", path: "/w", failure: null });

  const row = await screen.findByRole("treeitem", { name: "Fix the login" });
  expect(
    within(row).queryByRole("img", { name: /^Created by/u }),
  ).not.toBeInTheDocument();
});

it("names a task whose worktree failed by its failure, even when it is off", async () => {
  renderRow(
    { kind: "worktree", status: "failed", path: null, failure: "base-missing" },
    { state: "off" },
  );

  expect(
    await screen.findByRole("treeitem", {
      name: "Fix the login, worktree failed",
    }),
  ).toHaveAttribute("data-off", "true");
});

it("counts a session that needs you in the task's pill, from the listed status until the stream says otherwise", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { sessions: [session("unread")] },
  );
  const store = renderHook(() => hooks.useSessionStatusActions()).result
    .current;

  const row = await screen.findByRole("treeitem", {
    name: "Fix the login, 1 session needs you",
  });
  expect(row).toHaveAttribute("data-needs-you", "true");
  expect(
    screen.getByRole("img", { name: "1 session needs you" }),
  ).toHaveTextContent("1");
  expect(
    screen.queryByRole("img", { name: "Needs you" }),
  ).not.toBeInTheDocument();

  act(() => {
    store.apply([
      {
        sessionId: SESSION_ID,
        status: "working",
        markedUnread: false,
        silent: false,
      },
    ]);
  });
  expect(row).not.toHaveAttribute("data-needs-you");
  expect(
    screen.queryByRole("img", { name: /needs you/u }),
  ).not.toBeInTheDocument();

  act(() => {
    store.apply([
      {
        sessionId: SESSION_ID,
        status: "needs-input",
        markedUnread: false,
        silent: false,
      },
    ]);
  });
  expect(row).toHaveAttribute("data-needs-you", "true");
});

it("adds the unread comments of the task's documents to its pill, and says what each count is, in the pill and in the row's name", async () => {
  host.listUnread.mockResolvedValue({
    threads: [
      {
        threadId: "0190a4c0-0000-7000-8000-0000000000b1",
        taskId: TASK_ID,
        path: "plan.md",
        unread: 2,
        firstUnreadId: "0190a4c0-0000-7000-8000-0000000000c1",
      },
      {
        threadId: "0190a4c0-0000-7000-8000-0000000000b2",
        taskId: "0190a4c0-0000-7000-8000-0000000000ff",
        path: "plan.md",
        unread: 5,
        firstUnreadId: "0190a4c0-0000-7000-8000-0000000000c2",
      },
    ],
  });
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { sessions: [session("needs-input")] },
  );

  const pill = await screen.findByRole("img", {
    name: "2 unread comments · 1 session needs you",
  });

  expect(pill).toHaveTextContent("3");
  expect(
    screen.getByRole("treeitem", {
      name: "Fix the login, 3 waiting: 2 unread comments · 1 session needs you",
    }),
  ).toHaveAttribute("data-needs-you", "true");
});

it("leaves a failed session out of the pill, and marks the task red with its own dot", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { sessions: [session("needs-input")] },
  );
  const store = renderHook(() => hooks.useSessionStatusActions()).result
    .current;
  await screen.findByRole("img", { name: "1 session needs you" });

  act(() => {
    store.apply([
      {
        sessionId: SESSION_ID,
        status: "failed",
        markedUnread: false,
        silent: false,
      },
    ]);
  });

  const failed = screen.getByRole("img", { name: "Session failed" });
  expect(failed).toHaveAttribute("data-failed", "true");
  expect(failed).toHaveClass("text-destructive");
  expect(failed).toHaveAttribute("title", "A session of this task failed");
  expect(
    screen.queryByRole("img", { name: /needs you/u }),
  ).not.toBeInTheDocument();
});

it("keeps the mark of a task whose worktree failed in ink", async () => {
  renderRow({
    kind: "worktree",
    status: "failed",
    path: null,
    failure: "base-missing",
  });

  await screen.findByRole("treeitem", {
    name: "Fix the login, worktree failed",
  });
  expect(screen.getByRole("img", { name: "Needs you" })).not.toHaveAttribute(
    "data-failed",
  );
});

function renameSpies(): Renaming & {
  onRename: ReturnType<typeof vi.fn<(title: string) => void>>;
  onRenameEnd: ReturnType<typeof vi.fn<() => void>>;
} {
  return {
    renaming: true,
    onRename: vi.fn<(title: string) => void>(),
    onRenameEnd: vi.fn<() => void>(),
  };
}

it("opens a focused title field in place of its link while it is renamed, and does not drag", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { renaming: renameSpies() },
  );

  const field = await screen.findByRole("textbox", { name: "Task title" });
  expect(field).toHaveValue("Fix the login");
  expect(field).toHaveFocus();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByRole("treeitem")).toHaveAttribute("draggable", "false");
});

it("renames the task on Enter", async () => {
  const renaming = renameSpies();
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { renaming },
  );
  const field = await screen.findByRole("textbox", { name: "Task title" });

  fireEvent.change(field, { target: { value: "Fix the signup" } });
  fireEvent.keyDown(field, { key: "Enter" });

  expect(renaming.onRename).toHaveBeenCalledWith("Fix the signup");
  expect(renaming.onRenameEnd).toHaveBeenCalledOnce();
});

it("keeps the old title on Escape", async () => {
  const renaming = renameSpies();
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { renaming },
  );
  const field = await screen.findByRole("textbox", { name: "Task title" });

  fireEvent.change(field, { target: { value: "Fix the signup" } });
  fireEvent.keyDown(field, { key: "Escape" });

  expect(renaming.onRename).not.toHaveBeenCalled();
  expect(renaming.onRenameEnd).toHaveBeenCalledOnce();
});

it("counts a session its flow went past only when it asks for something or the user marked it unread", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { sessions: [session("unread")], past: [SESSION_ID] },
  );
  await screen.findByRole("treeitem", { name: "Fix the login" });
  const { result } = renderHook(() => hooks.useSessionStatusActions());
  const says = (status: Session["status"], markedUnread: boolean): void => {
    act(() => {
      result.current.apply([
        { sessionId: SESSION_ID, status, markedUnread, silent: false },
      ]);
    });
  };

  says("needs-input", false);
  expect(
    screen.getByRole("img", { name: "1 session needs you" }),
  ).toBeVisible();
  says("unread", false);
  expect(
    screen.queryByRole("img", { name: "1 session needs you" }),
  ).not.toBeInTheDocument();
  says("idle", true);
  expect(
    screen.getByRole("img", { name: "1 session needs you" }),
  ).toBeVisible();
});

it("counts a suspended step of its flow in the task's pill, next to a session that needs you", async () => {
  renderRow(
    { kind: "worktree", status: "ready", path: "/w", failure: null },
    { sessions: [session("unread")], stepsWaiting: 1 },
  );

  const row = await screen.findByRole("treeitem", {
    name: "Fix the login, 2 waiting: 1 session needs you · 1 step needs you",
  });
  expect(row).toHaveAttribute("data-needs-you", "true");
  expect(
    screen.getByRole("img", {
      name: "1 session needs you · 1 step needs you",
    }),
  ).toHaveTextContent("2");
});
