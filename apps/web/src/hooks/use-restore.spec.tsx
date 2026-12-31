import { ORPCError } from "@orpc/client";
import type {
  ArchivedList,
  RestoredTask,
  RestoreOutcome,
  Session,
  Task,
  TaskList,
} from "@repo/sdk";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type RestoreTarget, useRestore } from "~/hooks/use-restore";
import { invalidateArchived } from "~/lib/archived-queries";
import {
  archivedQuery,
  restoreRunQuery,
  taskListQuery,
  worktreePresenceQuery,
} from "~/lib/host-queries";

type RestoreInput = { taskId: string };
type RestoreSessionInput = { taskId: string; sessionId: string };
type RestoreWorktreeInput = { taskId: string; branch: string };

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  archived: vi.fn<() => Promise<unknown>>(),
  restore: vi.fn<(input: RestoreInput) => Promise<unknown>>(),
  restoreSettled: vi.fn<(input: RestoreInput) => Promise<unknown>>(),
  restoreRun: vi.fn<(input: RestoreInput) => Promise<unknown>>(),
  restoreSession: vi.fn<(input: RestoreSessionInput) => Promise<unknown>>(),
  restoreWorktree: vi.fn<(input: RestoreWorktreeInput) => Promise<unknown>>(),
  worktreePresence: vi.fn<(input: RestoreInput) => Promise<unknown>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
  notifySaveRefused: vi.fn<() => void>(),
  notifyUntilDismissed: vi.fn<(code: string, options: unknown) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifySaveRefused: host.notifySaveRefused,
    notifyUntilDismissed: host.notifyUntilDismissed,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    automation: { archived: {}, archivedRuns: {} },
    task: {
      list: () => host.list(),
      archived: () => host.archived(),
      restore: (input: RestoreInput) => host.restore(input),
      restoreSettled: (input: RestoreInput) => host.restoreSettled(input),
      restoreRun: (input: RestoreInput) => host.restoreRun(input),
      restoreWorktree: (input: RestoreWorktreeInput) =>
        host.restoreWorktree(input),
      worktreePresence: (input: RestoreInput) => host.worktreePresence(input),
    },
    session: {
      restore: (input: RestoreSessionInput) => host.restoreSession(input),
    },
    archive: {},
    script: { get: () => new Promise(() => undefined) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const RESTORED = "0190a4c0-0000-7000-8000-000000000001";
const OTHER = "0190a4c0-0000-7000-8000-000000000002";
const SESSION = "0190a4c0-0000-7000-8000-0000000000a1";

const ARCHIVED: ArchivedList = {
  tasks: [
    {
      id: RESTORED,
      title: "rate-limiting",
      repoName: "platform",
      flowName: null,
      sessionCount: 1,
      documentCount: 2,
      onCheckout: false,
      archivedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  sessions: [],
  flowConversations: [],
  toolConversations: [],
};

const TARGET: RestoreTarget = {
  kind: "task",
  taskId: RESTORED,
  title: "rate-limiting",
};

const DONE: RestoreOutcome = {
  outcome: "done",
  path: "/Users/ada/Verdikt/worktrees/platform/rate-limiting",
  shown: "~/Verdikt/worktrees/platform/rate-limiting",
  step: null,
  conflict: null,
};

let queryClient: QueryClient;
let restore: (target: RestoreTarget) => void = () => undefined;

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

function answer(sessionId: string | null): RestoredTask {
  return {
    task: { ...task(RESTORED, "rate-limiting"), state: "off" },
    sessionId,
  };
}

function Restorer() {
  restore = useRestore();
  return <Outlet />;
}

async function mount(path: string) {
  const root = createRootRoute({ component: Restorer });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId",
        component: () => <p>task page</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/work",
        component: () => <p>work</p>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <p>session</p>,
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
  await screen.findByText(/work|session|archived/);
  return router;
}

function observe(read: () => unknown): void {
  renderHook(read, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function sessionIdsOf(taskId: string): string[] {
  return (
    queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.find(({ id }) => id === taskId)
      ?.sessions.map(({ id }) => id) ?? []
  );
}

function archivedSessionIds(): string[] {
  return (
    queryClient
      .getQueryData<ArchivedList>(archivedQuery().queryKey)
      ?.sessions.map(({ id }) => id) ?? []
  );
}

function idsShown(): string[] {
  return (
    queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.map(({ id }) => id) ?? []
  );
}

function archivedIds(): string[] {
  return (
    queryClient
      .getQueryData<ArchivedList>(archivedQuery().queryKey)
      ?.tasks.map(({ id }) => id) ?? []
  );
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.archived.mockReturnValue(new Promise(() => undefined));
  host.restoreRun.mockReturnValue(new Promise(() => undefined));
  host.restoreSettled.mockResolvedValue(DONE);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(taskListQuery().queryKey, {
    tasks: [task(OTHER, "billing")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  queryClient.setQueryData(archivedQuery().queryKey, ARCHIVED);
});

it("takes the row out of Archived at the click, then puts the task first in the list and opens its session at the answer", async () => {
  const held = Promise.withResolvers<RestoredTask>();
  host.restore.mockReturnValue(held.promise);
  const router = await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(archivedIds()).toEqual([]);
  });
  expect(host.restore).toHaveBeenCalledWith({ taskId: RESTORED });
  expect(idsShown()).toEqual([OTHER]);

  held.resolve(answer(SESSION));

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${RESTORED}/sessions/${SESSION}`,
    );
  });
  expect(idsShown()).toEqual([RESTORED, OTHER]);
});

it("opens the session of a restored task as soon as the task is back in the list, while Archived is still read again", async () => {
  host.restore.mockResolvedValue(answer(SESSION));
  const router = await mount("/archived");
  observe(() => useQuery(archivedQuery()));

  restore(TARGET);

  await vi.waitFor(() => {
    expect(idsShown()).toEqual([RESTORED, OTHER]);
  });
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${RESTORED}/sessions/${SESSION}`,
    );
  });
  expect(queryClient.isFetching({ queryKey: archivedQuery().queryKey })).toBe(
    1,
  );
});

it("opens the work of a task that has no session to resume, then its page once it is restored", async () => {
  const held = Promise.withResolvers<RestoreOutcome>();
  host.restoreSettled.mockReturnValue(held.promise);
  host.restore.mockResolvedValue(answer(null));
  const router = await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${RESTORED}/work`);
  });
  held.resolve(DONE);

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${RESTORED}`);
  });
});

it("says what it replaced after the task is restored, so that notice is the one in front", async () => {
  host.restoreSettled.mockResolvedValue({
    ...DONE,
    conflict: { paths: ["logo.png"], commit: "0123456789abcdef" },
  });
  host.restore.mockResolvedValue(answer(SESSION));
  await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.notifyUntilDismissed).toHaveBeenCalled();
  });
  expect(host.notify.mock.invocationCallOrder[0]).toBeLessThan(
    host.notifyUntilDismissed.mock.invocationCallOrder[0] ?? 0,
  );
});

it("stays where the user went when the restore of a task without a session ends", async () => {
  const held = Promise.withResolvers<RestoreOutcome>();
  host.restoreSettled.mockReturnValue(held.promise);
  host.restore.mockResolvedValue(answer(null));
  const router = await mount("/archived");
  restore(TARGET);
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/tasks/${RESTORED}/work`);
  });

  await router.navigate({ to: "/archived" });
  held.resolve(DONE);

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith(
      "TASK.RESTORED",
      expect.anything(),
    );
  });
  await settled();
  expect(router.state.location.pathname).toBe("/archived");
});

it.each(["done", "failed"] as const)(
  "says which files replaced another version, and the commit that keeps it, when the restore is %s",
  async (outcome) => {
    host.restoreSettled.mockResolvedValue({
      ...DONE,
      outcome,
      conflict: {
        paths: ["logo.png", "src/limit.ts"],
        commit: "0123456789abcdef0123456789abcdef01234567",
      },
    });
    host.restore.mockResolvedValue(answer(SESSION));
    await mount("/archived");

    restore(TARGET);

    await vi.waitFor(() => {
      expect(host.notifyUntilDismissed).toHaveBeenCalledWith(
        "TASK.RESTORED_OVER",
        {
          about: RESTORED,
          values: {
            title: "rate-limiting",
            files: "logo.png, src/limit.ts",
            commit: "0123456789",
          },
        },
      );
    });
  },
);

it("says the task is restored, and where its worktree is back, once the restore is over", async () => {
  host.restore.mockResolvedValue(answer(SESSION));
  await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TASK.RESTORED", {
      path: "~/Verdikt/worktrees/platform/rate-limiting",
    });
  });
  expect(host.restoreSettled).toHaveBeenCalledWith({ taskId: RESTORED });
});

it("says a task that works in the checkout is back in it, with nothing said of a worktree", async () => {
  const restored = answer(SESSION);
  host.restore.mockResolvedValue({
    ...restored,
    task: {
      ...restored.task,
      worktree: { ...restored.task.worktree, kind: "checkout" },
    },
  });
  host.restoreSettled.mockResolvedValue({ ...DONE, shown: "~/code/platform" });
  await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TASK.CHECKOUT_RESTORED");
  });
});

it("asks the host once for a double click, and again once the host answered, while the restore still runs", async () => {
  const held = Promise.withResolvers<RestoredTask>();
  host.restore.mockReturnValueOnce(held.promise);
  host.restore.mockResolvedValue(answer(SESSION));
  host.restoreSettled.mockReturnValue(new Promise(() => undefined));
  await mount("/archived");

  restore(TARGET);
  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.restore).toHaveBeenCalledTimes(1);
  });
  await Promise.resolve();
  expect(host.restore).toHaveBeenCalledTimes(1);
  held.resolve(answer(SESSION));
  await vi.waitFor(() => {
    expect(host.restoreSettled).toHaveBeenCalledTimes(1);
  });
  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.restore).toHaveBeenCalledTimes(2);
  });
});

it("drops a read of Archived started before the click, so it cannot bring the row back", async () => {
  const older = Promise.withResolvers<ArchivedList>();
  host.archived.mockReturnValueOnce(older.promise).mockResolvedValue({
    tasks: [],
    sessions: [],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  const held = Promise.withResolvers<RestoredTask>();
  host.restore.mockReturnValue(held.promise);
  await mount("/archived");
  observe(() => useQuery(archivedQuery()));
  void invalidateArchived(queryClient);
  await vi.waitFor(() => {
    expect(host.archived).toHaveBeenCalledTimes(1);
  });

  restore(TARGET);
  await vi.waitFor(() => {
    expect(archivedIds()).toEqual([]);
  });
  older.resolve(ARCHIVED);
  await settled();

  expect(archivedIds()).toEqual([]);
  held.resolve(answer(SESSION));
  await vi.waitFor(() => {
    expect(host.archived).toHaveBeenCalledTimes(2);
  });
  expect(archivedIds()).toEqual([]);
});

it("drops a read of the task list started before the answer, so it cannot take the task back out", async () => {
  const older = Promise.withResolvers<TaskList>();
  host.list.mockReturnValueOnce(older.promise);
  const held = Promise.withResolvers<RestoredTask>();
  host.restore.mockReturnValue(held.promise);
  host.restoreSettled.mockReturnValue(new Promise(() => undefined));
  await mount("/archived");

  restore(TARGET);
  await vi.waitFor(() => {
    expect(host.restore).toHaveBeenCalled();
  });
  observe(() => useQuery(taskListQuery()));
  await vi.waitFor(() => {
    expect(host.list).toHaveBeenCalledTimes(1);
  });
  held.resolve(answer(SESSION));
  await vi.waitFor(() => {
    expect(idsShown()).toEqual([RESTORED, OTHER]);
  });
  older.resolve({
    tasks: [task(OTHER, "billing")],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  });
  await settled();

  expect(idsShown()).toEqual([RESTORED, OTHER]);
});

it("logs a restore whose end could not be read, and reads the restore again for its screen", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  host.restore.mockResolvedValue(answer(SESSION));
  host.restoreSettled.mockRejectedValue(new Error("lost"));
  await mount("/archived");
  queryClient.setQueryData(restoreRunQuery(RESTORED).queryKey, {
    run: null,
    next: 0,
  });

  restore(TARGET);

  await vi.waitFor(() => {
    expect(logged).toHaveBeenCalled();
  });
  expect(
    queryClient.getQueryState(restoreRunQuery(RESTORED).queryKey)
      ?.isInvalidated,
  ).toBe(true);
  expect(host.notifySaveRefused).not.toHaveBeenCalled();
  logged.mockRestore();
});

it("says at which step a restore stopped when the task is no longer on screen", async () => {
  const held = Promise.withResolvers<RestoreOutcome>();
  host.restoreSettled.mockReturnValue(held.promise);
  host.restore.mockResolvedValue(answer(SESSION));
  const router = await mount("/archived");
  restore(TARGET);
  await vi.waitFor(() => {
    expect(host.restoreSettled).toHaveBeenCalled();
  });

  await router.navigate({ to: "/archived" });
  held.resolve({
    outcome: "failed",
    path: null,
    shown: null,
    step: "documents",
    conflict: null,
  });

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TASK.RESTORE_INCOMPLETE", {
      step: "Putting the documents back",
    });
  });
});

it("leaves a failed restore to the screen of the task when it is on screen", async () => {
  host.restoreSettled.mockResolvedValue({
    outcome: "failed",
    path: null,
    shown: null,
    step: "worktree",
    conflict: null,
  });
  host.restore.mockResolvedValue(answer(SESSION));
  await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.restoreSettled).toHaveBeenCalled();
  });
  await Promise.resolve();
  expect(host.notify).not.toHaveBeenCalled();
});

it("says a refused restore was not saved, and reads Archived and the task list again from the host", async () => {
  host.restore.mockRejectedValue(new Error("refused"));
  const router = await mount("/archived");

  restore(TARGET);

  await vi.waitFor(() => {
    expect(host.notifySaveRefused).toHaveBeenCalled();
  });
  expect(
    queryClient.getQueryState(archivedQuery().queryKey)?.isInvalidated,
  ).toBe(true);
  expect(
    queryClient.getQueryState(taskListQuery().queryKey)?.isInvalidated,
  ).toBe(true);
  expect(router.state.location.pathname).toBe("/archived");
  expect(host.restoreSettled).not.toHaveBeenCalled();
});

describe("restoring a session", () => {
  const ARCHIVED_SESSION = "0190a4c0-0000-7000-8000-0000000000b1";
  const SESSION_TARGET: RestoreTarget = {
    kind: "session",
    taskId: OTHER,
    taskTitle: "billing",
    sessionId: ARCHIVED_SESSION,
    title: "Write the tests",
  };
  const RESTORED_SESSION: Session = {
    id: ARCHIVED_SESSION,
    title: "Write the tests",
    status: "idle",
    markedUnread: false,
    state: "off",
    lastActiveAt: "2026-01-01T00:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };

  beforeEach(() => {
    queryClient.setQueryData(archivedQuery().queryKey, {
      tasks: [],
      sessions: [
        {
          id: ARCHIVED_SESSION,
          title: "Write the tests",
          taskId: OTHER,
          taskTitle: "billing",
          repoName: "platform",
          archivedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      flowConversations: [],
      toolConversations: [],
    });
  });

  it("takes the row out of Archived at the click, then puts the session under its task and opens it at the answer", async () => {
    const held = Promise.withResolvers<Session>();
    host.restoreSession.mockReturnValue(held.promise);
    const router = await mount("/archived");

    restore(SESSION_TARGET);

    await vi.waitFor(() => {
      expect(archivedSessionIds()).toEqual([]);
    });
    expect(host.restoreSession).toHaveBeenCalledWith({
      taskId: OTHER,
      sessionId: ARCHIVED_SESSION,
    });
    expect(sessionIdsOf(OTHER)).toEqual([]);

    held.resolve(RESTORED_SESSION);

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/tasks/${OTHER}/sessions/${ARCHIVED_SESSION}`,
      );
    });
    expect(sessionIdsOf(OTHER)).toEqual([ARCHIVED_SESSION]);
    expect(host.notify).toHaveBeenCalledWith("SESSION.RESTORED", {
      title: "Write the tests",
      task: "billing",
    });
    expect(host.restore).not.toHaveBeenCalled();
  });

  it("opens the restored session as soon as it is back under its task, while Archived is still read again", async () => {
    host.restoreSession.mockResolvedValue(RESTORED_SESSION);
    const router = await mount("/archived");
    observe(() => useQuery(archivedQuery()));

    restore(SESSION_TARGET);

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/tasks/${OTHER}/sessions/${ARCHIVED_SESSION}`,
      );
    });
    expect(queryClient.isFetching({ queryKey: archivedQuery().queryKey })).toBe(
      1,
    );
  });

  it("drops a read of Archived started before the click, so it cannot bring the row back", async () => {
    const older = Promise.withResolvers<ArchivedList>();
    host.archived.mockReturnValueOnce(older.promise);
    host.restoreSession.mockReturnValue(new Promise(() => undefined));
    await mount("/archived");
    observe(() => useQuery(archivedQuery()));
    void invalidateArchived(queryClient);
    await vi.waitFor(() => {
      expect(host.archived).toHaveBeenCalledTimes(1);
    });

    restore(SESSION_TARGET);
    await vi.waitFor(() => {
      expect(archivedSessionIds()).toEqual([]);
    });
    older.resolve({
      tasks: [],
      sessions: [
        {
          id: ARCHIVED_SESSION,
          title: "Write the tests",
          taskId: OTHER,
          taskTitle: "billing",
          repoName: "platform",
          archivedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      flowConversations: [],
      toolConversations: [],
    });
    await settled();

    expect(archivedSessionIds()).toEqual([]);
  });

  it("drops a read of the task list started before the answer, so it cannot take the session back out", async () => {
    const older = Promise.withResolvers<TaskList>();
    host.list.mockReturnValueOnce(older.promise);
    const held = Promise.withResolvers<Session>();
    host.restoreSession.mockReturnValue(held.promise);
    await mount("/archived");

    restore(SESSION_TARGET);
    await vi.waitFor(() => {
      expect(host.restoreSession).toHaveBeenCalled();
    });
    observe(() => useQuery(taskListQuery()));
    await vi.waitFor(() => {
      expect(host.list).toHaveBeenCalledTimes(1);
    });
    held.resolve(RESTORED_SESSION);
    await vi.waitFor(() => {
      expect(sessionIdsOf(OTHER)).toEqual([ARCHIVED_SESSION]);
    });
    older.resolve({
      tasks: [task(OTHER, "billing")],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
    await settled();

    expect(sessionIdsOf(OTHER)).toEqual([ARCHIVED_SESSION]);
  });

  it("reads the task list again once the host answered, so the sessions take the host's order", async () => {
    const EARLIER = "0190a4c0-0000-7000-8000-0000000000c1";
    const earlier: Session = { ...RESTORED_SESSION, id: EARLIER };
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [{ ...task(OTHER, "billing"), sessions: [earlier] }],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
    const fresh = Promise.withResolvers<TaskList>();
    host.list
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockReturnValueOnce(fresh.promise);
    host.restoreSession.mockResolvedValue(RESTORED_SESSION);
    await mount("/archived");
    observe(() => useQuery(taskListQuery()));

    restore(SESSION_TARGET);
    await vi.waitFor(() => {
      expect(host.list).toHaveBeenCalledTimes(2);
    });
    fresh.resolve({
      tasks: [
        {
          ...task(OTHER, "billing"),
          sessions: [RESTORED_SESSION, earlier],
        },
      ],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });

    await vi.waitFor(() => {
      expect(sessionIdsOf(OTHER)).toEqual([ARCHIVED_SESSION, EARLIER]);
    });
  });

  it("asks the host once for a double click", async () => {
    host.restoreSession.mockReturnValue(new Promise(() => undefined));
    await mount("/archived");

    restore(SESSION_TARGET);
    restore(SESSION_TARGET);

    await vi.waitFor(() => {
      expect(host.restoreSession).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    expect(host.restoreSession).toHaveBeenCalledTimes(1);
  });

  it("says a refused restore was not saved, stays put, and reads Archived and the task list again", async () => {
    host.restoreSession.mockRejectedValue(new Error("refused"));
    const router = await mount("/archived");

    restore(SESSION_TARGET);

    await vi.waitFor(() => {
      expect(host.notifySaveRefused).toHaveBeenCalledOnce();
    });
    expect(router.state.location.pathname).toBe("/archived");
    expect(
      queryClient.getQueryState(archivedQuery().queryKey)?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(taskListQuery().queryKey)?.isInvalidated,
    ).toBe(true);
  });

  it("says the task must be restored first when the host refuses because the task is archived", async () => {
    host.restoreSession.mockRejectedValue(
      new ORPCError("SESSION.TASK_ARCHIVED"),
    );
    const router = await mount("/archived");

    restore(SESSION_TARGET);

    await vi.waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("SESSION.TASK_ARCHIVED");
    });
    expect(host.notifySaveRefused).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/archived");
  });
});

describe("restoring the missing worktree of a task", () => {
  const WORKTREE: RestoreTarget = {
    kind: "worktree",
    taskId: RESTORED,
    title: "rate-limiting",
    branch: "new-from-base",
  };

  function shown(): Task | undefined {
    return queryClient
      .getQueryData<TaskList>(taskListQuery().queryKey)
      ?.tasks.find(({ id }) => id === RESTORED);
  }

  beforeEach(() => {
    host.worktreePresence.mockReturnValue(new Promise(() => undefined));
    queryClient.setQueryData(taskListQuery().queryKey, {
      tasks: [task(OTHER, "billing"), task(RESTORED, "rate-limiting")],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
  });

  it("starts the restore with the branch the user picked, keeps the task in its place and opens its session at the answer", async () => {
    host.restoreWorktree.mockResolvedValue(answer(SESSION));
    const router = await mount(`/tasks/${RESTORED}/work`);

    restore(WORKTREE);

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(
        `/tasks/${RESTORED}/sessions/${SESSION}`,
      );
    });
    expect(host.restoreWorktree).toHaveBeenCalledWith({
      taskId: RESTORED,
      branch: "new-from-base",
    });
    expect(host.restore).not.toHaveBeenCalled();
    expect(idsShown()).toEqual([OTHER, RESTORED]);
    expect(shown()?.state).toBe("off");
  });

  it("opens the work of the task when there is no session to resume", async () => {
    host.restoreSettled.mockReturnValue(new Promise(() => undefined));
    host.restoreWorktree.mockResolvedValue(answer(null));
    const router = await mount(`/tasks/${RESTORED}/sessions/${SESSION}`);

    restore(WORKTREE);

    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(`/tasks/${RESTORED}/work`);
    });
  });

  it("asks the host once for a double click", async () => {
    host.restoreWorktree.mockReturnValue(new Promise(() => undefined));
    await mount(`/tasks/${RESTORED}/work`);

    restore(WORKTREE);
    restore(WORKTREE);

    await vi.waitFor(() => {
      expect(host.restoreWorktree).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    expect(host.restoreWorktree).toHaveBeenCalledTimes(1);
  });

  it("says the task is restored once the restore is over, and reads again whether the worktree is there", async () => {
    host.restoreWorktree.mockResolvedValue(answer(SESSION));
    host.worktreePresence.mockResolvedValue({
      kind: "present",
      shown: null,
      branch: null,
    });
    await mount(`/tasks/${RESTORED}/work`);
    queryClient.setQueryData(worktreePresenceQuery(RESTORED).queryKey, {
      kind: "missing",
      shown: "~/Verdikt/worktrees/platform/rate-limiting",
      branch: null,
    });
    observe(() => useQuery(worktreePresenceQuery(RESTORED)));

    restore(WORKTREE);

    await vi.waitFor(() => {
      expect(host.notify).toHaveBeenCalledWith("TASK.RESTORED", {
        path: "~/Verdikt/worktrees/platform/rate-limiting",
      });
    });
    await vi.waitFor(() => {
      expect(
        queryClient.getQueryData(worktreePresenceQuery(RESTORED).queryKey),
      ).toEqual({ kind: "present", shown: null, branch: null });
    });
    expect(host.worktreePresence.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("says a refused restore was not saved, and reads the task list again", async () => {
    host.restoreWorktree.mockRejectedValue(new Error("refused"));
    host.list.mockResolvedValue({
      tasks: [task(RESTORED, "rate-limiting")],
      flowConversations: [],
      toolConversations: [],
      automationRuns: [],
    });
    observe(() => useQuery(taskListQuery()));
    await mount(`/tasks/${RESTORED}/work`);

    restore(WORKTREE);

    await vi.waitFor(() => {
      expect(host.notifySaveRefused).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      expect(idsShown()).toEqual([RESTORED]);
    });
    expect(host.restoreSettled).not.toHaveBeenCalled();
  });

  it("reads again whether the worktree is there and how its restore went when the host refuses", async () => {
    host.restoreWorktree.mockRejectedValue(new Error("refused"));
    host.worktreePresence.mockResolvedValue({
      kind: "missing",
      shown: "~/Verdikt/worktrees/platform/rate-limiting",
      branch: null,
    });
    host.restoreRun.mockResolvedValue(null);
    observe(() => useQuery(worktreePresenceQuery(RESTORED)));
    observe(() => useQuery(restoreRunQuery(RESTORED)));
    await mount(`/tasks/${RESTORED}/work`);
    await vi.waitFor(() => {
      expect(host.worktreePresence).toHaveBeenCalledTimes(1);
      expect(host.restoreRun).toHaveBeenCalledTimes(1);
    });

    restore(WORKTREE);

    await vi.waitFor(() => {
      expect(host.worktreePresence).toHaveBeenCalledTimes(2);
      expect(host.restoreRun).toHaveBeenCalledTimes(2);
    });
  });
});
