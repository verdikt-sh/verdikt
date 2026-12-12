import { ORPCError } from "@orpc/client";
import type { Session, Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, renderHook } from "@testing-library/react";
import { createContext, type ReactNode, use } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import {
  useArchiveRequest,
  useArchiveRequestActions,
} from "~/hooks/use-archive-request";
import { type RunRowAction, useRunRowAction } from "~/hooks/use-row-actions";
import { taskListQuery } from "~/lib/host-queries";
import { describeMenu } from "~/lib/open-in-menu";
import type { RowContext, RowTarget } from "~/lib/row-actions";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  turnTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  turnSession: vi.fn<(input: unknown) => Promise<unknown>>(),
  pinTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  unpinTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  markUnread: vi.fn<(input: unknown) => Promise<unknown>>(),
  openInList: vi.fn<() => Promise<unknown>>(),
  openTask: vi.fn<(input: unknown) => Promise<unknown>>(),
  copy: vi.fn<(text: string) => Promise<void>>(),
  archiveSession: vi.fn<(input: unknown) => Promise<unknown>>(),
  putDown: vi.fn<(input: unknown) => Promise<unknown>>(),
  markAllRead: vi.fn<(input: unknown) => Promise<unknown>>(),
  notifyUndoable: vi.fn<(code: string, options: unknown) => () => void>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
  notifySaveRefused: vi.fn<() => void>(),
  notifyRetryable: vi.fn<(code: string, options: unknown) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: {
      list: () => host.list(),
      turn: (input: unknown) => host.turnTask(input),
      pin: (input: unknown) => host.pinTask(input),
      unpin: (input: unknown) => host.unpinTask(input),
      archive: () => new Promise(() => undefined),
      archiveSettled: () => new Promise(() => undefined),
      restore: () => new Promise(() => undefined),
      restoreSettled: () => new Promise(() => undefined),
      restoreWorktree: () => new Promise(() => undefined),
    },
    session: {
      turn: (input: unknown) => host.turnSession(input),
      markUnread: (input: unknown) => host.markUnread(input),
      archive: (input: unknown) => host.archiveSession(input),
      restore: () => new Promise(() => undefined),
    },
    openIn: {
      list: () => host.openInList(),
      openTask: (input: unknown) => host.openTask(input),
    },
    team: { putDown: (input: unknown) => host.putDown(input) },
    comment: {
      listUnread: () => new Promise(() => undefined),
      markAllRead: (input: unknown) => host.markAllRead(input),
    },
    script: { get: () => host.list() },
    claudeCode: { models: () => host.list() },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifySaveRefused: host.notifySaveRefused,
    notifyRetryable: host.notifyRetryable,
    notifyUndoable: host.notifyUndoable,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

type Run = ReturnType<RunRowAction<string>>;

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

const ZED = { id: "zed", kind: "editor", name: "Zed", hidden: false } as const;
const FINDER = {
  id: "finder",
  kind: "finder",
  name: "Finder",
  hidden: false,
} as const;
const PALETTE: Partial<RowContext> = {
  surface: "command-menu",
  openIn: describeMenu([ZED, FINDER]),
};

let queryClient: QueryClient;

const Hooked = createContext<ReactNode>(null);

const router = createRouter({
  routeTree: createRootRoute({ component: () => use(Hooked) }),
  history: createMemoryHistory({ initialEntries: ["/"] }),
});

function session(state: Session["state"]): Session {
  return {
    id: SESSION_ID,
    title: "Plan",
    status: "idle",
    markedUnread: false,
    state,
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
  };
}

function task(state: Task["state"], sessionState: Session["state"]): Task {
  return {
    id: TASK_ID,
    title: "Fix the login",
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [session(sessionState)],
    repoName: "platform",
    branch: null,
    worktree: { status: "ready", path: "/repos/platform", failure: null },
    state,
  };
}

function taskTarget(state: Task["state"]): RowTarget {
  return { kind: "task", task: task(state, state) };
}

function sessionTarget(state: Session["state"]): RowTarget {
  const owner = task("on", state);
  return { kind: "session", task: owner, session: session(state) };
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Hooked value={children}>
        <RouterProvider router={router} />
      </Hooked>
    </QueryClientProvider>
  );
}

function runner(context: Partial<RowContext> = {}) {
  const onRename = vi.fn<(target: RowTarget) => string>(() => "renaming");
  const { result } = renderHook(
    () =>
      useRunRowAction({
        context: {
          agentLaunchBlock: null,
          shownSessionId: null,
          statusOf: (listed) => listed.status,
          runningOf: () => undefined,
          unreadCommentsOf: () => 0,
          surface: "row-menu",
          openIn: null,
          ...context,
        },
        onRename,
      }),
    { wrapper },
  );
  return { run: result.current, onRename };
}

async function settled(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function shown(): TaskList | undefined {
  return queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
}

beforeAll(async () => {
  await router.load();
});

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.openInList.mockResolvedValue({ items: [ZED, FINDER], detected: true });
  host.openTask.mockResolvedValue({ shown: "~/Verdikt/fix-login" });
  host.copy.mockResolvedValue();
  vi.stubGlobal("navigator", { clipboard: { writeText: host.copy } });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [task("on", "on")],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("turns a task off at once and says so, as the task view does", async () => {
  host.turnTask.mockResolvedValue(null);
  const { run } = runner();

  act(() => {
    run(taskTarget("on"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      state: "off",
    });
  });
  expect(shown()?.tasks[0]?.state).toBe("off");
  expect(host.notify).toHaveBeenCalledWith("TASK.TURNED_OFF");
});

it("turns a task that is off back on and says it is turning on", async () => {
  host.turnTask.mockResolvedValue(null);
  const { run } = runner();

  act(() => {
    run(taskTarget("off"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      state: "on",
    });
  });
  expect(host.notify).toHaveBeenCalledWith("TASK.TURNING_ON");
});

it("marks every comment of a task read on the host, from its row", async () => {
  host.markAllRead.mockResolvedValue(null);
  const { run } = runner({ unreadCommentsOf: () => 2 });

  let ran: Run | undefined;
  act(() => {
    ran = run(taskTarget("on"), "mark-comments-read");
  });

  expect(ran).toEqual({ kind: "ran" });
  await vi.waitFor(() => {
    expect(host.markAllRead).toHaveBeenCalledWith({
      taskId: TASK_ID,
      path: null,
    });
  });
});

it("marks nothing read on a task with no unread comment", () => {
  const { run } = runner();

  expect(run(taskTarget("on"), "mark-comments-read")).toEqual({
    kind: "refused",
  });
  expect(host.markAllRead).not.toHaveBeenCalled();
});

it("resumes a paused task, whose launch is stopped, by turning it on so launch runs again", async () => {
  host.turnTask.mockResolvedValue(null);
  const { run } = runner({ runningOf: () => "stopped" });

  act(() => {
    run(taskTarget("on"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      state: "on",
    });
  });
});

it("turns off a paused task, whose launch is stopped, so its teardown runs", async () => {
  host.turnTask.mockResolvedValue(null);
  const { run } = runner({ runningOf: () => "stopped" });

  act(() => {
    run(taskTarget("on"), "turn-off");
  });

  await vi.waitFor(() => {
    expect(host.turnTask).toHaveBeenCalledWith({
      taskId: TASK_ID,
      state: "off",
    });
  });
  expect(host.notify).toHaveBeenCalledWith("TASK.TURNED_OFF");
});

function pickedUpTarget(state: "on" | "off"): RowTarget {
  return {
    kind: "task",
    task: {
      ...task(state, "on"),
      pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
    },
  };
}

it.each([
  ["on", "off"],
  ["off", "on"],
] as const)(
  "turns a picked-up task that reads %s to %s from its row, as a task of mine",
  async (from, to) => {
    host.turnTask.mockResolvedValue(null);
    const { run } = runner();

    let ran: Run = { kind: "refused" };
    act(() => {
      ran = run(pickedUpTarget(from), "turn");
    });

    expect(ran).toEqual({ kind: "ran" });
    await vi.waitFor(() => {
      expect(host.turnTask).toHaveBeenCalledWith({
        taskId: TASK_ID,
        state: to,
      });
    });
  },
);

it("puts a picked-up task down on the host and takes it out of the list", async () => {
  host.putDown.mockReturnValue(new Promise(() => undefined));
  const { run } = runner();
  const picked: Task = {
    ...task("on", "on"),
    pickedUp: { memberName: "Léa Moreau", memberTaskState: "on" },
  };
  queryClient.setQueryData(taskListQuery().queryKey, { tasks: [picked] });

  let ran: Run = { kind: "refused" };
  act(() => {
    ran = run({ kind: "task", task: picked }, "put-down");
  });

  expect(ran).toEqual({ kind: "ran" });
  await vi.waitFor(() => {
    expect(host.putDown).toHaveBeenCalledWith({ taskId: TASK_ID });
  });
  expect(shown()?.tasks).toEqual([]);
});

it("says the change was not saved when the host refuses to turn a task", async () => {
  host.turnTask.mockRejectedValue(new Error("refused"));
  const { run } = runner();

  act(() => {
    run(taskTarget("on"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.notifySaveRefused).toHaveBeenCalledOnce();
  });
  expect(shown()?.tasks[0]?.state).toBe("on");
});

it("turns a session off", async () => {
  host.turnSession.mockResolvedValue(null);
  const { run } = runner();

  act(() => {
    run(sessionTarget("on"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      state: "off",
    });
  });
  expect(host.notify).not.toHaveBeenCalled();
});

it("says the change was not saved when the host refuses to turn a session off", async () => {
  host.turnSession.mockRejectedValue(new Error("refused"));
  const { run } = runner();

  act(() => {
    run(sessionTarget("on"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.notifySaveRefused).toHaveBeenCalledOnce();
  });
});

it("resumes a session that is off", async () => {
  host.turnSession.mockResolvedValue(null);
  const { run } = runner();

  act(() => {
    run(sessionTarget("off"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.turnSession).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      state: "on",
    });
  });
});

it("tells why a refused resume failed, by the host's code", async () => {
  host.turnSession.mockRejectedValue(
    new ORPCError("SESSION.CONVERSATION_NOT_FOUND"),
  );
  const { run } = runner();

  act(() => {
    run(sessionTarget("off"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SESSION.CONVERSATION_NOT_FOUND");
  });
  expect(host.notifySaveRefused).not.toHaveBeenCalled();
});

it("says the session could not be resumed when the host gives no code", async () => {
  host.turnSession.mockRejectedValue(new Error("gone"));
  const { run } = runner();

  act(() => {
    run(sessionTarget("off"), "turn");
  });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SESSION.NOT_RESUMED");
  });
});

it("hands a rename to its caller without asking the host, and gives back what the caller returned", () => {
  const { run, onRename } = runner();
  const target = sessionTarget("on");

  let ran: Run = { kind: "refused" };
  act(() => {
    ran = run(target, "rename");
  });

  expect(ran).toEqual({ kind: "renamed", renamed: "renaming" });
  expect(onRename).toHaveBeenCalledWith(target);
  expect(host.turnTask).not.toHaveBeenCalled();
  expect(host.turnSession).not.toHaveBeenCalled();
});

it("hands a task archive to the confirmation, without asking the host", () => {
  const { run } = runner();
  const { result } = renderHook(() => ({
    requested: useArchiveRequest(),
    actions: useArchiveRequestActions(),
  }));
  const target = taskTarget("on");

  let ran: Run = { kind: "refused" };
  act(() => {
    ran = run(target, "archive");
  });

  expect(ran).toEqual({ kind: "ran" });
  expect(result.current.requested).toBe(target.task);
  expect(host.turnTask).not.toHaveBeenCalled();
  act(() => {
    result.current.actions.close();
  });
  expect(result.current.requested).toBeNull();
});

it("archives a session at once, with no confirmation, and offers to undo it", async () => {
  host.archiveSession.mockResolvedValue(null);
  host.notifyUndoable.mockReturnValue(() => undefined);
  const { run } = runner();
  const { result } = renderHook(() => useArchiveRequest());

  let ran: Run = { kind: "refused" };
  act(() => {
    ran = run(sessionTarget("on"), "archive");
  });

  expect(ran).toEqual({ kind: "ran" });
  expect(result.current).toBeNull();
  await vi.waitFor(() => {
    expect(host.archiveSession).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });
  expect(host.notifyUndoable).toHaveBeenCalledWith("SESSION.ARCHIVED", {
    detail: "Plan",
    onUndo: expect.any(Function),
  });
});

it("pins a task at once, and says nothing when the host keeps it", async () => {
  host.pinTask.mockResolvedValue(null);
  const { run } = runner();

  act(() => {
    run(taskTarget("on"), "pin");
  });

  await vi.waitFor(() => {
    expect(host.pinTask).toHaveBeenCalledWith({ taskId: TASK_ID });
  });
  expect(shown()?.tasks[0]?.pinned).toBe(true);
  expect(host.notify).not.toHaveBeenCalled();
  expect(host.notifySaveRefused).not.toHaveBeenCalled();
});

it("unpins a pinned task", async () => {
  host.unpinTask.mockResolvedValue(null);
  const pinned: RowTarget = {
    kind: "task",
    task: { ...task("on", "on"), pinned: true },
  };
  const { run } = runner();

  act(() => {
    run(pinned, "pin");
  });

  await vi.waitFor(() => {
    expect(host.unpinTask).toHaveBeenCalledWith({ taskId: TASK_ID });
  });
  expect(host.pinTask).not.toHaveBeenCalled();
});

it("says the change was not saved when the host refuses to pin a task", async () => {
  host.pinTask.mockRejectedValue(new Error("refused"));
  const { run } = runner();

  act(() => {
    run(taskTarget("on"), "pin");
  });

  await vi.waitFor(() => {
    expect(host.notifySaveRefused).toHaveBeenCalledOnce();
  });
  expect(shown()?.tasks[0]?.pinned).toBe(false);
});

it("pins no session, since only a task is pinned", () => {
  const { run } = runner();

  act(() => {
    run(sessionTarget("on"), "pin");
  });

  expect(host.pinTask).not.toHaveBeenCalled();
  expect(host.unpinTask).not.toHaveBeenCalled();
  expect(shown()?.tasks[0]?.pinned).toBe(false);
});

it("marks a session unread on the host, and leaves the list as it is", async () => {
  host.markUnread.mockResolvedValue(null);
  const { run } = runner();
  const before = shown();

  act(() => {
    run(sessionTarget("on"), "mark-unread");
  });

  await vi.waitFor(() => {
    expect(host.markUnread).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });
  expect(shown()).toBe(before);
  expect(host.notifySaveRefused).not.toHaveBeenCalled();
});

it("marks, from the command menu, the session of the task on screen", async () => {
  host.markUnread.mockResolvedValue(null);
  const shownId = "0190a4c0-0000-7000-9000-000000000002";
  const owner: Task = {
    ...task("on", "on"),
    sessions: [
      session("on"),
      {
        ...session("on"),
        id: shownId,
        lastActiveAt: "2026-11-16T08:00:00.000Z",
      },
    ],
  };
  const { run } = runner({ surface: "command-menu", shownSessionId: shownId });

  act(() => {
    run({ kind: "task", task: owner }, "mark-unread");
  });

  await vi.waitFor(() => {
    expect(host.markUnread).toHaveBeenCalledWith({ sessionId: shownId });
  });
});

it("marks nothing on a task row of the sidebar, even with the session on screen", () => {
  const { run } = runner({ shownSessionId: SESSION_ID });

  act(() => {
    run(taskTarget("on"), "mark-unread");
  });

  expect(host.markUnread).not.toHaveBeenCalled();
});

it("says the change was not saved when the host refuses to mark a session unread", async () => {
  host.markUnread.mockRejectedValue(new Error("refused"));
  const { run } = runner();

  act(() => {
    run(sessionTarget("on"), "mark-unread");
  });

  await vi.waitFor(() => {
    expect(host.notifySaveRefused).toHaveBeenCalledOnce();
  });
});

it("says it ran the action it was asked for", () => {
  host.markUnread.mockResolvedValue(null);
  const { run } = runner();

  let ran: Run = { kind: "refused" };
  act(() => {
    ran = run(sessionTarget("on"), "mark-unread");
  });

  expect(ran).toEqual({ kind: "ran" });
});

it("runs no action the row greys out, and says so", async () => {
  const { run } = runner({
    agentLaunchBlock: "Claude Code is not installed",
    statusOf: () => "unread",
  });

  let ran: Run[] = [];
  act(() => {
    ran = [
      run(sessionTarget("on"), "mark-unread"),
      run(sessionTarget("off"), "turn"),
    ];
  });

  await settled();

  expect(ran).toEqual([{ kind: "refused" }, { kind: "refused" }]);
  expect(host.markUnread).not.toHaveBeenCalled();
  expect(host.turnSession).not.toHaveBeenCalled();
});

it("marks a session that is working", async () => {
  host.markUnread.mockResolvedValue(null);
  const { run } = runner({ statusOf: () => "working" });

  act(() => {
    run(sessionTarget("on"), "mark-unread");
  });
  await settled();

  expect(host.markUnread).toHaveBeenCalledWith({ sessionId: SESSION_ID });
});

it("marks the session it greys Mark as unread by, from the same shown status", async () => {
  const { run } = runner({
    surface: "command-menu",
    shownSessionId: SESSION_ID,
    statusOf: (listed) => (listed.id === SESSION_ID ? "unread" : "idle"),
  });

  act(() => {
    run(taskTarget("on"), "mark-unread");
  });
  await settled();

  expect(host.markUnread).not.toHaveBeenCalled();
});

it("opens the task in the first item of Open in, then in Finder, without a toast, as ⌘ O and ⇧ ⌘ O do", async () => {
  const { run } = runner(PALETTE);

  act(() => {
    run(taskTarget("on"), "open-in");
  });
  await vi.waitFor(() => {
    expect(host.openTask).toHaveBeenCalled();
  });
  await settled();
  expect(host.notify).not.toHaveBeenCalled();
  act(() => {
    run(taskTarget("on"), "open-in-finder");
  });

  await vi.waitFor(() => {
    expect(host.openTask.mock.calls).toEqual([
      [{ taskId: TASK_ID, itemId: "zed" }],
      [{ taskId: TASK_ID, itemId: "finder" }],
    ]);
  });
});

it("copies the branch name and says so", async () => {
  const { run } = runner(PALETTE);
  const target: RowTarget = {
    kind: "task",
    task: { ...task("on", "on"), branch: "verdikt/fix-login" },
  };

  let ran: Run = { kind: "refused" };
  act(() => {
    ran = run(target, "copy-branch");
  });

  expect(ran).toEqual({ kind: "ran" });
  expect(host.copy).toHaveBeenCalledWith("verdikt/fix-login");
  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TASK.BRANCH_COPIED");
  });
});

it("copies nothing for a task with no branch, nor opens anything before the list is read", async () => {
  const { run } = runner({ ...PALETTE, openIn: null });

  let ran: Run[] = [];
  act(() => {
    ran = [
      run(taskTarget("on"), "copy-branch"),
      run(taskTarget("on"), "open-in"),
      run(taskTarget("on"), "open-in-finder"),
    ];
  });
  await settled();

  expect(ran).toEqual([
    { kind: "refused" },
    { kind: "refused" },
    { kind: "refused" },
  ]);
  expect(host.copy).not.toHaveBeenCalled();
  expect(host.openTask).not.toHaveBeenCalled();
});

it("offers none of the command menu's actions in the row menu", () => {
  const { run } = runner({ openIn: PALETTE.openIn ?? null });

  let ran: Run = { kind: "ran" };
  act(() => {
    ran = run(taskTarget("on"), "open-in");
  });

  expect(ran).toEqual({ kind: "refused" });
});
