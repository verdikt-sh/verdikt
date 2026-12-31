import { ORPCError } from "@orpc/client";
import type { Session, Task, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useArchive, useRequestArchive } from "~/hooks/use-archive";
import {
  useArchiveRequest,
  useArchiveRequestActions,
} from "~/hooks/use-archive-request";
import { archivedQuery, taskListQuery } from "~/lib/host-queries";
import type { RowTarget } from "~/lib/row-actions";

type ArchiveInput = { taskId: string };
type ArchiveSessionInput = { sessionId: string };
type RestoreSessionInput = { taskId: string; sessionId: string };

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  archived: vi.fn<() => Promise<unknown>>(),
  archive: vi.fn<(input: ArchiveInput) => Promise<null>>(),
  archiveSettled:
    vi.fn<(input: ArchiveInput) => Promise<{ outcome: "done" | "failed" }>>(),
  archiveSession: vi.fn<(input: ArchiveSessionInput) => Promise<null>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
  notifyRetryable:
    vi.fn<
      (code: string, options: { detail: string; onRetry: () => void }) => void
    >(),
  notifyUndoable:
    vi.fn<
      (
        code: string,
        options: { detail: string; onUndo: () => void },
      ) => () => void
    >(),
  dismiss: vi.fn<() => void>(),
  restore: vi.fn<(input: ArchiveInput) => Promise<unknown>>(),
  restoreSettled: vi.fn<(input: ArchiveInput) => Promise<unknown>>(),
  restoreSession: vi.fn<(input: RestoreSessionInput) => Promise<unknown>>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyRetryable: host.notifyRetryable,
    notifyUndoable: host.notifyUndoable,
    notifyFailure: failureNoticeOn(host.notify),
    notifyFixedFailure: (_error: unknown, code: string) => host.notify(code),
  };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    automation: {
      list: () => Promise.resolve({ automations: [] }),
      archived: {},
      archivedRuns: {},
    },
    task: {
      list: () => host.list(),
      archived: () => host.archived(),
      archive: (input: ArchiveInput) => host.archive(input),
      archiveSettled: (input: ArchiveInput) => host.archiveSettled(input),
      restore: (input: ArchiveInput) => host.restore(input),
      restoreSettled: (input: ArchiveInput) => host.restoreSettled(input),
      restoreWorktree: () => new Promise(() => undefined),
      worktreePresence: () => new Promise(() => undefined),
      restoreRun: () => new Promise(() => undefined),
    },
    session: {
      archive: (input: ArchiveSessionInput) => host.archiveSession(input),
      restore: (input: RestoreSessionInput) => host.restoreSession(input),
    },
    archive: {},
    script: { get: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const FIRST = "0190a4c0-0000-7000-8000-000000000001";
const SECOND = "0190a4c0-0000-7000-8000-000000000002";
const THIRD = "0190a4c0-0000-7000-8000-000000000003";

let queryClient: QueryClient;
let request: Task | null = null;
let archive: (target: RowTarget) => void = () => undefined;
let openRequest: (task: Task) => void = () => undefined;
let requestArchive: (target: RowTarget) => void = () => undefined;
let closeRequest: () => void = () => undefined;

function task(id: string, title: string): Task {
  return {
    id,
    title,
    orgId: null,
    pinned: false,
    pickedUp: null,
    sessions: [],
    repoName: "platform",
    branch: `verdikt/${title}`,
    worktree: {
      kind: "worktree",
      status: "ready",
      path: "/repos/platform",
      failure: null,
    },
    state: "on",
  };
}

const LIST: TaskList = {
  tasks: [
    task(FIRST, "rate-limiting"),
    task(SECOND, "login-page"),
    { ...task(THIRD, "billing"), pinned: true },
  ],
  flowConversations: [],
  toolConversations: [],
  automationRuns: [],
};

function Archiver() {
  archive = useArchive();
  requestArchive = useRequestArchive();
  ({ open: openRequest, close: closeRequest } = useArchiveRequestActions());
  request = useArchiveRequest();
  return <Outlet />;
}

async function mount(path: string) {
  const root = createRootRoute({ component: Archiver });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId",
        component: () => <p>task</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <p>session</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/new-task",
        component: () => <p>new task</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/archived",
        component: () => <p>archived</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByText(/task|session|archived/);
  return router;
}

function idsShown(): string[] {
  return (
    queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.map(({ id }) => id) ?? []
  );
}

function targetOf(id: string): RowTarget {
  const found = LIST.tasks.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(id);
  return { kind: "task", task: found };
}

beforeEach(() => {
  closeRequest();
  for (const mock of Object.values(host)) mock.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.archived.mockReturnValue(new Promise(() => undefined));
  host.archiveSettled.mockResolvedValue({ outcome: "done" });
  host.notifyUndoable.mockReturnValue(host.dismiss);
  host.restoreSettled.mockReturnValue(new Promise(() => undefined));
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, LIST);
});

it("leaves for the first task of the sidebar, says so, then asks the host, the task gone first, and leaves the confirmation to its dialog", async () => {
  const held = Promise.withResolvers<null>();
  host.archive.mockReturnValue(held.promise);
  const router = await mount(`/tasks/${FIRST}`);
  openRequest(targetOf(FIRST).task);
  await vi.waitFor(() => {
    expect(request).not.toBeNull();
  });

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.notifyUndoable).toHaveBeenCalled();
  });
  expect(request).toBe(targetOf(FIRST).task);
  expect(host.notifyUndoable).toHaveBeenCalledWith("TASK.ARCHIVED", {
    detail: "rate-limiting · the branch is kept",
    onUndo: expect.any(Function),
  });
  await vi.waitFor(() => {
    expect(host.archive).toHaveBeenCalledWith({ taskId: FIRST });
  });
  expect(router.state.location.pathname).toBe(`/tasks/${THIRD}`);
  expect(idsShown()).toEqual([SECOND, THIRD]);
  expect(host.archiveSettled).not.toHaveBeenCalled();

  held.resolve(null);

  await vi.waitFor(() => {
    expect(host.archiveSettled).toHaveBeenCalledWith({ taskId: FIRST });
  });
  expect(idsShown()).toEqual([SECOND, THIRD]);
  expect(host.notifyRetryable).not.toHaveBeenCalled();
});

it("goes to New task when the last task on screen is archived", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [task(FIRST, "rate-limiting")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  host.archive.mockResolvedValue(null);
  const router = await mount(`/tasks/${FIRST}`);

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe("/new-task");
  });
  expect(router.history.length).toBe(1);
});

it("stays where it is when the archived task is not on screen", async () => {
  host.archive.mockResolvedValue(null);
  const router = await mount(`/tasks/${SECOND}`);

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.archiveSettled).toHaveBeenCalledTimes(1);
  });
  expect(router.state.location.pathname).toBe(`/tasks/${SECOND}`);
});

it("puts the task back where it was and says the task could not be archived when the host refuses", async () => {
  host.archive.mockRejectedValue(new Error("refused"));
  await mount(`/tasks/${SECOND}`);

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalledTimes(1);
  });
  expect(host.notifyRetryable).toHaveBeenCalledWith("TASK.NOT_ARCHIVED", {
    error: expect.any(Error),
    detail: "rate-limiting · try again in a moment.",
    onRetry: expect.any(Function),
  });
  expect(idsShown()).toEqual([FIRST, SECOND, THIRD]);
  expect(host.archiveSettled).not.toHaveBeenCalled();
  expect(host.dismiss).toHaveBeenCalledTimes(1);
});

it("gives the host's reason when its refusal carries a known code", async () => {
  host.archive.mockRejectedValue(new ORPCError("DATABASE.DISK_FULL"));
  await mount(`/tasks/${SECOND}`);

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalledWith("TASK.NOT_ARCHIVED", {
      error: expect.any(Error),
      detail:
        "The disk is full, so Verdikt could not save. Free some space, then try again.",
      onRetry: expect.any(Function),
    });
  });
});

function retryOf(): () => void {
  const options = host.notifyRetryable.mock.calls.at(-1)?.[1];
  if (options === undefined) throw new Error("no Try again");
  return options.onRetry;
}

it("does not go back to the refused task it left", async () => {
  host.archive.mockRejectedValue(new Error("refused"));
  const router = await mount(`/tasks/${FIRST}`);

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalled();
  });
  expect(idsShown()).toEqual([FIRST, SECOND, THIRD]);
  expect(router.state.location.pathname).toBe(`/tasks/${THIRD}`);
});

it("archives the task again from Try again, without asking for the confirmation", async () => {
  host.archive.mockRejectedValueOnce(new Error("refused"));
  const router = await mount(`/tasks/${SECOND}`);
  archive(targetOf(FIRST));
  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalled();
  });
  host.archive.mockResolvedValue(null);

  retryOf()();

  await vi.waitFor(() => {
    expect(host.archiveSettled).toHaveBeenCalledWith({ taskId: FIRST });
  });
  expect(host.archive).toHaveBeenCalledTimes(2);
  expect(idsShown()).toEqual([SECOND, THIRD]);
  expect(host.notifyUndoable).toHaveBeenCalledTimes(2);
  expect(request).toBeNull();
  expect(router.state.location.pathname).toBe(`/tasks/${SECOND}`);
});

it("leaves the task again when Try again runs while it is back on screen", async () => {
  host.archive.mockRejectedValueOnce(new Error("refused"));
  const router = await mount(`/tasks/${FIRST}`);
  archive(targetOf(FIRST));
  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalled();
  });
  host.archive.mockResolvedValue(null);
  await router.navigate({ to: "/tasks/$taskId", params: { taskId: FIRST } });

  retryOf()();

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${THIRD}`);
  });
});

it("archives once when Try again is pressed twice", async () => {
  host.archive.mockRejectedValueOnce(new Error("refused"));
  await mount(`/tasks/${SECOND}`);
  archive(targetOf(FIRST));
  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalled();
  });
  const held = Promise.withResolvers<null>();
  host.archive.mockReturnValue(held.promise);

  retryOf()();
  retryOf()();
  held.resolve(null);

  await vi.waitFor(() => {
    expect(host.archiveSettled).toHaveBeenCalledTimes(1);
  });
  expect(host.archive).toHaveBeenCalledTimes(2);
});

function undoOf(): () => void {
  const options = host.notifyUndoable.mock.calls[0]?.[1];
  if (options === undefined) throw new Error("no Undo");
  return options.onUndo;
}

it("restores the task from Undo once the host has archived it", async () => {
  const held = Promise.withResolvers<null>();
  host.archive.mockReturnValue(held.promise);
  host.restore.mockReturnValue(new Promise(() => undefined));
  await mount(`/tasks/${SECOND}`);
  archive(targetOf(FIRST));
  await vi.waitFor(() => {
    expect(host.archive).toHaveBeenCalled();
  });

  undoOf()();
  await Promise.resolve();
  expect(host.restore).not.toHaveBeenCalled();

  held.resolve(null);

  await vi.waitFor(() => {
    expect(host.restore).toHaveBeenCalledWith({ taskId: FIRST });
  });
});

it("restores nothing from Undo when the host refused the archive", async () => {
  host.archive.mockRejectedValue(new Error("refused"));
  await mount(`/tasks/${SECOND}`);
  archive(targetOf(FIRST));
  await vi.waitFor(() => {
    expect(host.notifyRetryable).toHaveBeenCalled();
  });

  undoOf()();
  await Promise.resolve();

  expect(host.restore).not.toHaveBeenCalled();
});

it("says the worktree could not be deleted when the cleanup fails, and never puts the task back", async () => {
  host.archive.mockResolvedValue(null);
  host.archiveSettled.mockResolvedValue({ outcome: "failed" });
  await mount(`/tasks/${SECOND}`);

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TASK.ARCHIVE_INCOMPLETE");
  });
  expect(idsShown()).toEqual([SECOND, THIRD]);
  expect(host.notifyRetryable).not.toHaveBeenCalled();
});

it("says nothing of a worktree nor of a branch when the cleanup of a task in the checkout fails", async () => {
  host.archive.mockResolvedValue(null);
  host.archiveSettled.mockResolvedValue({ outcome: "failed" });
  await mount(`/tasks/${SECOND}`);
  const target = targetOf(FIRST);

  archive({
    ...target,
    task: {
      ...target.task,
      worktree: { ...target.task.worktree, kind: "checkout" },
    },
  });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith(
      "TASK.CHECKOUT_ARCHIVE_INCOMPLETE",
    );
  });
  expect(host.notifyUndoable).toHaveBeenCalledWith(
    "TASK.CHECKOUT_ARCHIVED",
    expect.objectContaining({
      detail: "rate-limiting · your checkout is unchanged",
    }),
  );
});

it("rereads the archived list once the host has archived the task", async () => {
  host.archive.mockResolvedValue(null);
  await mount(`/tasks/${SECOND}`);
  queryClient.setQueryData(archivedQuery().queryKey, {
    tasks: [],
    sessions: [],
    flowConversations: [],
    toolConversations: [],
  });

  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(
      queryClient.getQueryState(archivedQuery().queryKey)?.isInvalidated,
    ).toBe(true);
  });
});

it("archives once when the confirmation is given twice", async () => {
  host.archive.mockResolvedValue(null);
  await mount(`/tasks/${SECOND}`);

  archive(targetOf(FIRST));
  archive(targetOf(FIRST));

  await vi.waitFor(() => {
    expect(host.archiveSettled).toHaveBeenCalledTimes(1);
  });
  expect(host.archive).toHaveBeenCalledTimes(1);
  expect(host.notifyUndoable).toHaveBeenCalledTimes(1);
});

const SESSION = "0190a4c0-0000-7000-9000-000000000001";
const OTHER_SESSION = "0190a4c0-0000-7000-9000-000000000002";

function session(id: string, title: string): Session {
  return {
    id,
    title,
    status: "idle",
    markedUnread: false,
    state: "on",
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

const WITH_SESSIONS: Task = {
  ...task(FIRST, "rate-limiting"),
  sessions: [
    session(SESSION, "Implement the middleware"),
    session(OTHER_SESSION, "Write the tests"),
  ],
};

function sessionTarget(): RowTarget {
  const [found] = WITH_SESSIONS.sessions;
  if (found === undefined) throw new Error("no session");
  return { kind: "session", task: WITH_SESSIONS, session: found };
}

function sessionIdsShown(): string[] {
  return (
    queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.find(({ id }) => id === FIRST)
      ?.sessions.map(({ id }) => id) ?? []
  );
}

describe("a session", () => {
  beforeEach(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [WITH_SESSIONS, task(SECOND, "login-page")],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("takes the session out, leaves for its task, says so, then asks the host, and leaves a task confirmation alone", async () => {
    const held = Promise.withResolvers<null>();
    host.archiveSession.mockReturnValue(held.promise);
    const router = await mount(`/tasks/${FIRST}/sessions/${SESSION}`);
    queryClient.setQueryData(archivedQuery().queryKey, {
      tasks: [],
      sessions: [],
      flowConversations: [],
      toolConversations: [],
    });
    openRequest(WITH_SESSIONS);
    await vi.waitFor(() => {
      expect(request).not.toBeNull();
    });

    archive(sessionTarget());

    await vi.waitFor(() => {
      expect(host.archiveSession).toHaveBeenCalledWith({ sessionId: SESSION });
    });
    expect(request).toBe(WITH_SESSIONS);
    expect(host.notifyUndoable).toHaveBeenCalledWith("SESSION.ARCHIVED", {
      detail: "Implement the middleware",
      onUndo: expect.any(Function),
    });
    expect(router.state.location.pathname).toBe(`/tasks/${FIRST}`);
    expect(router.history.length).toBe(1);
    expect(sessionIdsShown()).toEqual([OTHER_SESSION]);

    held.resolve(null);

    await vi.waitFor(() => {
      expect(
        queryClient.getQueryState(archivedQuery().queryKey)?.isInvalidated,
      ).toBe(true);
    });
    expect(sessionIdsShown()).toEqual([OTHER_SESSION]);
    expect(host.archive).not.toHaveBeenCalled();
    expect(host.archiveSettled).not.toHaveBeenCalled();
    expect(host.notifyRetryable).not.toHaveBeenCalled();
  });

  it("stays where it is when the archived session is not on screen", async () => {
    host.archiveSession.mockResolvedValue(null);
    const router = await mount(`/tasks/${FIRST}/sessions/${OTHER_SESSION}`);

    archive(sessionTarget());

    await vi.waitFor(() => {
      expect(host.archiveSession).toHaveBeenCalledTimes(1);
    });
    expect(router.state.location.pathname).toBe(
      `/tasks/${FIRST}/sessions/${OTHER_SESSION}`,
    );
  });

  it("puts the session back where it was and says the session could not be archived when the host refuses", async () => {
    host.archiveSession.mockRejectedValue(new Error("refused"));
    await mount(`/tasks/${SECOND}`);

    archive(sessionTarget());

    await vi.waitFor(() => {
      expect(host.notifyRetryable).toHaveBeenCalledTimes(1);
    });
    expect(host.notifyRetryable).toHaveBeenCalledWith("SESSION.NOT_ARCHIVED", {
      error: expect.any(Error),
      detail: "Implement the middleware · try again in a moment.",
      onRetry: expect.any(Function),
    });
    expect(sessionIdsShown()).toEqual([SESSION, OTHER_SESSION]);
    expect(host.dismiss).toHaveBeenCalledTimes(1);
  });

  it("gives the host's reason when its refusal carries a known code", async () => {
    host.archiveSession.mockRejectedValue(
      new ORPCError("SESSION.TASK_ARCHIVED"),
    );
    await mount(`/tasks/${SECOND}`);

    archive(sessionTarget());

    await vi.waitFor(() => {
      expect(host.notifyRetryable).toHaveBeenCalledWith(
        "SESSION.NOT_ARCHIVED",
        {
          error: expect.any(Error),
          detail: "This session's task is archived. Restore the task first.",
          onRetry: expect.any(Function),
        },
      );
    });
  });

  it("does not go back to the refused session it left", async () => {
    host.archiveSession.mockRejectedValue(new Error("refused"));
    const router = await mount(`/tasks/${FIRST}/sessions/${SESSION}`);

    archive(sessionTarget());

    await vi.waitFor(() => {
      expect(host.notifyRetryable).toHaveBeenCalled();
    });
    expect(sessionIdsShown()).toEqual([SESSION, OTHER_SESSION]);
    expect(router.state.location.pathname).toBe(`/tasks/${FIRST}`);
  });

  it("archives the session again from Try again, once when pressed twice", async () => {
    host.archiveSession.mockRejectedValueOnce(new Error("refused"));
    await mount(`/tasks/${SECOND}`);
    archive(sessionTarget());
    await vi.waitFor(() => {
      expect(host.notifyRetryable).toHaveBeenCalled();
    });
    const held = Promise.withResolvers<null>();
    host.archiveSession.mockReturnValue(held.promise);

    retryOf()();
    retryOf()();

    await vi.waitFor(() => {
      expect(sessionIdsShown()).toEqual([OTHER_SESSION]);
    });
    held.resolve(null);
    await vi.waitFor(() => {
      expect(host.notifyUndoable).toHaveBeenCalledTimes(2);
    });
    expect(host.archiveSession).toHaveBeenCalledTimes(2);
  });

  it("restores the session from Undo once the host has archived it", async () => {
    const held = Promise.withResolvers<null>();
    host.archiveSession.mockReturnValue(held.promise);
    host.restoreSession.mockReturnValue(new Promise(() => undefined));
    await mount(`/tasks/${SECOND}`);
    archive(sessionTarget());
    await vi.waitFor(() => {
      expect(host.archiveSession).toHaveBeenCalled();
    });

    undoOf()();
    await Promise.resolve();
    expect(host.restoreSession).not.toHaveBeenCalled();

    held.resolve(null);

    await vi.waitFor(() => {
      expect(host.restoreSession).toHaveBeenCalledWith({
        taskId: FIRST,
        sessionId: SESSION,
      });
    });
    expect(host.restore).not.toHaveBeenCalled();
  });

  it("restores nothing from Undo when the host refused the archive", async () => {
    host.archiveSession.mockRejectedValue(new Error("refused"));
    await mount(`/tasks/${SECOND}`);
    archive(sessionTarget());
    await vi.waitFor(() => {
      expect(host.notifyRetryable).toHaveBeenCalled();
    });

    undoOf()();
    await Promise.resolve();

    expect(host.restoreSession).not.toHaveBeenCalled();
  });

  it("archives once when asked twice", async () => {
    const held = Promise.withResolvers<null>();
    host.archiveSession.mockReturnValue(held.promise);
    await mount(`/tasks/${SECOND}`);

    archive(sessionTarget());
    archive(sessionTarget());
    held.resolve(null);

    await vi.waitFor(() => {
      expect(host.archiveSession).toHaveBeenCalledTimes(1);
    });
    expect(host.notifyUndoable).toHaveBeenCalledTimes(1);
  });
});

describe("asking to archive", () => {
  beforeEach(() => {
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [WITH_SESSIONS, task(SECOND, "login-page")],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("opens the confirmation for a task, without asking the host", async () => {
    await mount(`/tasks/${SECOND}`);

    requestArchive({ kind: "task", task: WITH_SESSIONS });

    await vi.waitFor(() => {
      expect(request).toBe(WITH_SESSIONS);
    });
    expect(host.archive).not.toHaveBeenCalled();
    expect(host.notifyUndoable).not.toHaveBeenCalled();
  });

  it("archives a session at once, with no confirmation", async () => {
    host.archiveSession.mockResolvedValue(null);
    await mount(`/tasks/${SECOND}`);

    requestArchive(sessionTarget());

    await vi.waitFor(() => {
      expect(host.archiveSession).toHaveBeenCalledWith({ sessionId: SESSION });
    });
    expect(request).toBeNull();
  });
});
