import type { ScriptRun, Session, TaskList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CLAUDE, AGENTS } from "~/__tests__/agents";
import {
  useCreateSession,
  useSessionTurning,
  useTurnSession,
} from "~/api/session.mutations";
import {
  endWaking,
  readSessionWaking,
  useSessionWaking,
} from "~/hooks/use-session-waking";
import { agentModelsQuery } from "~/lib/agent-queries";
import { scriptRunQuery, taskListQuery } from "~/lib/host-queries";
import { askWake, takeWake } from "~/lib/session-wake";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  turn: vi.fn<(input: unknown) => Promise<unknown>>(),
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  models: vi.fn<(input: { fresh: boolean }) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    task: { list: () => host.list() },
    session: {
      turn: (input: unknown) => host.turn(input),
      create: (input: unknown) => host.create(input),
      start: () => Promise.resolve({}),
    },
    script: { get: () => host.list() },
    agentProvider: {
      list: () => Promise.resolve({ agents: AGENTS }),
      models: (input: { fresh: boolean }) => host.models(input),
    },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const OTHER_ID = "0190a4c0-0000-7000-9000-000000000002";

const LAUNCH = {} as ScriptRun;

let queryClient: QueryClient;

function session(id: string, state: Session["state"]): Session {
  return {
    id,
    title: id,
    status: "idle",
    markedUnread: false,
    state,
    lastActiveAt: "2026-11-16T10:00:00.000Z",
    conversationMissing: false,
    agent: "claude",
  };
}

function list(
  taskState: "on" | "off",
  sessions = [session(SESSION_ID, "off"), session(OTHER_ID, "off")],
): TaskList {
  return {
    tasks: [
      {
        id: TASK_ID,
        title: "Fix the login",
        orgId: null,
        pinned: false,
        pickedUp: null,
        sessions,
        repoName: "platform",
        branch: null,
        worktree: {
          kind: "worktree",
          status: "ready",
          path: "/repos/platform",
          failure: null,
        },
        state: taskState,
      },
    ],
    flowConversations: [],
    toolConversations: [],
    automationRuns: [],
  };
}

beforeEach(() => {
  host.list.mockReset();
  host.list.mockReturnValue(new Promise(() => undefined));
  host.turn.mockReset();
  host.create.mockReset();
  host.models.mockReset();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function shown(): TaskList | undefined {
  return queryClient.getQueryData<TaskList>(taskListQuery().queryKey);
}

it("shows the session on at once and tells it is turning, then forgets nothing of a task that was on", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("on"));
  queryClient.setQueryData(scriptRunQuery(TASK_ID, "launch").queryKey, LAUNCH);
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const { result } = renderHook(
    () => ({
      turn: useTurnSession(),
      turning: useSessionTurning(SESSION_ID),
      otherTurning: useSessionTurning(OTHER_ID),
    }),
    { wrapper },
  );

  act(() => {
    result.current.turn.mutate({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "on",
    });
  });

  await vi.waitFor(() => {
    expect(shown()?.tasks[0]?.sessions.map((one) => one.state)).toEqual([
      "on",
      "off",
    ]);
  });
  expect(result.current.turning).toBe(true);
  expect(result.current.otherTurning).toBe(false);
  expect(host.turn).toHaveBeenCalledWith({
    sessionId: SESSION_ID,
    state: "on",
  });
  await act(async () => {
    answer.resolve(null);
    await answer.promise;
  });
  await vi.waitFor(() => {
    expect(result.current.turning).toBe(false);
  });
  expect(
    queryClient.getQueryData(scriptRunQuery(TASK_ID, "launch").queryKey),
  ).toBe(LAUNCH);
});

it("turns a task that was off back on with its session, and forgets its scripts once the host agreed", async () => {
  const otherTask = "0190a4c0-0000-7000-8000-000000000002";
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  queryClient.setQueryData(scriptRunQuery(TASK_ID, "launch").queryKey, LAUNCH);
  queryClient.setQueryData(
    scriptRunQuery(TASK_ID, "teardown").queryKey,
    LAUNCH,
  );
  queryClient.setQueryData(
    scriptRunQuery(otherTask, "launch").queryKey,
    LAUNCH,
  );
  host.turn.mockResolvedValue(null);
  const { result } = renderHook(() => useTurnSession(), { wrapper });

  await act(async () => {
    await result.current.mutateAsync({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "on",
    });
  });

  expect(shown()?.tasks[0]?.state).toBe("on");
  expect(
    queryClient.getQueryData(scriptRunQuery(TASK_ID, "launch").queryKey),
  ).toBeUndefined();
  expect(
    queryClient.getQueryData(scriptRunQuery(TASK_ID, "teardown").queryKey),
  ).toBeUndefined();
  expect(
    queryClient.getQueryData(scriptRunQuery(otherTask, "launch").queryKey),
  ).toBe(LAUNCH);
});

it("puts the task and its session back as they were when the host refuses", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  host.turn.mockRejectedValue(new Error("refused"));
  const { result } = renderHook(() => useTurnSession(), { wrapper });

  await act(async () => {
    await result.current
      .mutateAsync({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        state: "on",
      })
      .catch(() => null);
  });

  expect(shown()).toEqual(list("off"));
});

it("leaves the task and a session whose conversation is missing as they are while the host checks it again", async () => {
  const missing = list("off", [
    { ...session(SESSION_ID, "off"), conversationMissing: true },
  ]);
  queryClient.setQueryData(taskListQuery().queryKey, missing);
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const { result } = renderHook(() => useTurnSession(), { wrapper });

  act(() => {
    result.current.mutate({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "on",
    });
  });

  await vi.waitFor(() => {
    expect(host.turn).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      state: "on",
    });
  });
  expect(shown()).toEqual(missing);
  await act(async () => {
    answer.reject(new Error("refused"));
    await answer.promise.catch(() => null);
  });
  await vi.waitFor(() => {
    expect(result.current.isError).toBe(true);
  });
  expect(shown()).toEqual(missing);
});

it("turns a session off in the list without touching its task", async () => {
  queryClient.setQueryData(
    taskListQuery().queryKey,
    list("on", [session(SESSION_ID, "on")]),
  );
  host.turn.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useTurnSession(), { wrapper });

  act(() => {
    result.current.mutate({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "off",
    });
  });

  await vi.waitFor(() => {
    expect(shown()?.tasks[0]?.sessions[0]?.state).toBe("off");
  });
  expect(shown()?.tasks[0]?.state).toBe("on");
});

it("drops the wake a click asked for a session it turns off, so the agent stays off", async () => {
  queryClient.setQueryData(
    taskListQuery().queryKey,
    list("on", [session(SESSION_ID, "on")]),
  );
  host.turn.mockReturnValue(new Promise(() => undefined));
  const { result } = renderHook(() => useTurnSession(), { wrapper });
  const clicked = Date.now() - 1;

  act(() => {
    result.current.mutate({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "off",
    });
  });
  await vi.waitFor(() => {
    expect(shown()?.tasks[0]?.sessions[0]?.state).toBe("off");
  });
  askWake(SESSION_ID, clicked);

  expect(takeWake(SESSION_ID)).toBe(false);
});

it("puts back only its session and its task's state when the host refuses, and keeps what changed meanwhile", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const { result } = renderHook(() => useTurnSession(), { wrapper });
  let turning: Promise<unknown> = Promise.resolve();
  act(() => {
    turning = result.current
      .mutateAsync({ taskId: TASK_ID, sessionId: SESSION_ID, state: "on" })
      .catch(() => null);
  });
  await vi.waitFor(() => {
    expect(shown()?.tasks[0]?.state).toBe("on");
  });

  queryClient.setQueryData<TaskList>(taskListQuery().queryKey, (current) =>
    current === undefined
      ? current
      : {
          tasks: current.tasks.map((task) => ({
            ...task,
            title: "Fix the login on Safari",
            sessions: task.sessions.map((one) =>
              one.id === OTHER_ID ? { ...one, state: "on" as const } : one,
            ),
          })),
          flowConversations: [],
          toolConversations: [],
          automationRuns: [],
        },
  );
  await act(async () => {
    answer.reject(new Error("refused"));
    await turning;
  });

  expect(shown()?.tasks[0]).toMatchObject({
    title: "Fix the login on Safari",
    state: "off",
  });
  expect(shown()?.tasks[0]?.sessions.map((one) => one.state)).toEqual([
    "off",
    "on",
  ]);
});

it("says a session wakes from the turn that turns it on, it alone, and no longer once it is turned off", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("on"));
  host.turn.mockResolvedValue(null);
  const { result } = renderHook(
    () => ({
      turn: useTurnSession(),
      waking: useSessionWaking(SESSION_ID),
      other: useSessionWaking(OTHER_ID),
    }),
    { wrapper },
  );
  const turn = async (state: Session["state"]): Promise<void> => {
    await act(async () => {
      await result.current.turn.mutateAsync({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        state,
      });
    });
  };
  expect(result.current.waking).toBe(false);

  await turn("on");
  expect(result.current.waking).toBe(true);
  expect(result.current.other).toBe(false);

  await turn("off");
  expect(result.current.waking).toBe(false);
});

it("says a session no longer wakes once the host refused to turn it on", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  const answer = Promise.withResolvers<null>();
  host.turn.mockReturnValue(answer.promise);
  const { result } = renderHook(() => useTurnSession(), { wrapper });
  let turning: Promise<unknown> = Promise.resolve();
  act(() => {
    turning = result.current
      .mutateAsync({ taskId: TASK_ID, sessionId: SESSION_ID, state: "on" })
      .catch(() => null);
  });
  await vi.waitFor(() => {
    expect(readSessionWaking(SESSION_ID)).toBe(true);
  });

  await act(async () => {
    answer.reject(new Error("refused"));
    await turning;
  });

  expect(readSessionWaking(SESSION_ID)).toBe(false);
});

it("keeps saying a session wakes however long ago it was turned on, until something ends the wake", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  host.turn.mockResolvedValue(null);
  const { result } = renderHook(
    () => ({
      turn: useTurnSession(),
      waking: useSessionWaking(SESSION_ID),
    }),
    { wrapper },
  );
  await act(async () => {
    await result.current.turn.mutateAsync({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "on",
    });
  });

  act(() => {
    queryClient.getMutationCache().clear();
  });
  expect(result.current.waking).toBe(true);

  act(() => {
    endWaking(SESSION_ID);
  });
  expect(result.current.waking).toBe(false);
});

function modelsWith(hooksOff: boolean) {
  return { models: [], complete: true, hooksOff };
}

it("reads Claude Code's settings again when a session is turned on while they turn the hooks off, so the notice goes once they are back", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  queryClient.setQueryData(
    agentModelsQuery(CLAUDE.id).queryKey,
    modelsWith(true),
  );
  host.turn.mockResolvedValue(null);
  host.models.mockImplementation(
    ({ fresh }) =>
      new Promise((resolve) => {
        setTimeout(resolve, fresh ? 5 : 0, modelsWith(!fresh));
      }),
  );
  const { result } = renderHook(() => useTurnSession(), { wrapper });

  await act(async () => {
    await result.current.mutateAsync({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "on",
    });
  });

  await vi.waitFor(() => {
    expect(
      queryClient.getQueryData(agentModelsQuery(CLAUDE.id).queryKey),
    ).toEqual(modelsWith(false));
  });
  expect(host.models).toHaveBeenCalledWith({
    agent: "claude",
    fresh: true,
  });
});

it("reads no settings again when a session is turned on while the hooks are on, or is turned off", async () => {
  queryClient.setQueryData(taskListQuery().queryKey, list("off"));
  queryClient.setQueryData(
    agentModelsQuery(CLAUDE.id).queryKey,
    modelsWith(false),
  );
  host.turn.mockResolvedValue(null);
  const { result } = renderHook(() => useTurnSession(), { wrapper });

  for (const state of ["on", "off"] as const) {
    await act(async () => {
      await result.current.mutateAsync({
        taskId: TASK_ID,
        sessionId: SESSION_ID,
        state,
      });
    });
  }

  expect(host.models).not.toHaveBeenCalled();
});

describe("useCreateSession", () => {
  const NEW_ID = "0190a4c0-0000-7000-9000-000000000003";
  const NEW_SESSION = {
    id: NEW_ID,
    taskId: TASK_ID,
    prompt: "\n  Add a test for the expiry\nthen more",
    inputs: null,
    from: "base" as const,
    withoutTools: [],
    askToolsOf: [],
    model: "opus",
    effort: "high" as const,
    permissionMode: "own" as const,
    fastMode: false,
  };

  it("shows the new session first under its task at once, titled by its prompt, and sends it", async () => {
    queryClient.setQueryData(taskListQuery().queryKey, list("on"));
    queryClient.setQueryData(
      scriptRunQuery(TASK_ID, "launch").queryKey,
      LAUNCH,
    );
    const answer = Promise.withResolvers<Session>();
    host.create.mockReturnValue(answer.promise);
    const { result } = renderHook(() => useCreateSession(), { wrapper });

    act(() => {
      result.current.mutate(NEW_SESSION);
    });

    await vi.waitFor(() => {
      expect(shown()?.tasks[0]?.sessions.map((one) => one.id)).toEqual([
        NEW_ID,
        SESSION_ID,
        OTHER_ID,
      ]);
    });
    expect(shown()?.tasks[0]?.sessions[0]).toMatchObject({
      title: "Add a test for the expiry",
      status: "idle",
      markedUnread: false,
      state: "on",
    });
    expect(host.create).toHaveBeenCalledWith(NEW_SESSION);
    await act(async () => {
      answer.resolve(session(NEW_ID, "on"));
      await answer.promise;
    });
    expect(
      queryClient.getQueryData(scriptRunQuery(TASK_ID, "launch").queryKey),
    ).toBe(LAUNCH);
  });

  it("turns a task that was off back on, and forgets its scripts once the host agreed", async () => {
    queryClient.setQueryData(taskListQuery().queryKey, list("off"));
    queryClient.setQueryData(
      scriptRunQuery(TASK_ID, "launch").queryKey,
      LAUNCH,
    );
    host.create.mockResolvedValue(session(NEW_ID, "on"));
    const { result } = renderHook(() => useCreateSession(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(NEW_SESSION);
    });

    expect(shown()?.tasks[0]?.state).toBe("on");
    expect(
      queryClient.getQueryData(scriptRunQuery(TASK_ID, "launch").queryKey),
    ).toBeUndefined();
  });

  it("takes the session away and puts the task back off when the host refuses", async () => {
    queryClient.setQueryData(taskListQuery().queryKey, list("off"));
    queryClient.setQueryData(
      scriptRunQuery(TASK_ID, "launch").queryKey,
      LAUNCH,
    );
    host.create.mockRejectedValue(new Error("refused"));
    const { result } = renderHook(() => useCreateSession(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(NEW_SESSION).catch(() => null);
    });

    expect(shown()).toEqual(list("off"));
    expect(
      queryClient.getQueryData(scriptRunQuery(TASK_ID, "launch").queryKey),
    ).toBe(LAUNCH);
  });

  it("leaves a task that was on, on, when the host refuses", async () => {
    queryClient.setQueryData(taskListQuery().queryKey, list("on"));
    host.create.mockRejectedValue(new Error("refused"));
    const { result } = renderHook(() => useCreateSession(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(NEW_SESSION).catch(() => null);
    });

    expect(shown()).toEqual(list("on"));
  });
});

it("sends a turn of one session while the stop of another is slow, and keeps the turns of one session in order", async () => {
  queryClient.setQueryData(
    taskListQuery().queryKey,
    list("on", [session(SESSION_ID, "on"), session(OTHER_ID, "off")]),
  );
  const stopped = Promise.withResolvers<null>();
  host.turn.mockReturnValueOnce(stopped.promise).mockResolvedValue(null);
  const { result } = renderHook(() => useTurnSession(), { wrapper });
  const turn = (sessionId: string, state: Session["state"]) =>
    result.current.mutateAsync({ taskId: TASK_ID, sessionId, state });

  let turns: Promise<unknown> = Promise.resolve();
  act(() => {
    turns = Promise.all([
      turn(SESSION_ID, "off"),
      turn(SESSION_ID, "on"),
      turn(OTHER_ID, "on"),
    ]);
  });

  await vi.waitFor(() => {
    expect(host.turn.mock.calls).toEqual([
      [{ sessionId: SESSION_ID, state: "off" }],
      [{ sessionId: OTHER_ID, state: "on" }],
    ]);
  });
  await act(async () => {
    stopped.resolve(null);
    await turns;
  });
  expect(host.turn).toHaveBeenLastCalledWith({
    sessionId: SESSION_ID,
    state: "on",
  });
  expect(host.turn).toHaveBeenCalledTimes(3);
});

it("reads the list again only once the last turn has ended, so no answer hides the turn of another session", async () => {
  queryClient.setQueryData(
    taskListQuery().queryKey,
    list("on", [session(SESSION_ID, "on"), session(OTHER_ID, "off")]),
  );
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const stopped = Promise.withResolvers<null>();
  host.turn.mockReturnValueOnce(stopped.promise).mockResolvedValue(null);
  const { result } = renderHook(() => useTurnSession(), { wrapper });
  let stopping: Promise<unknown> = Promise.resolve();
  act(() => {
    stopping = result.current.mutateAsync({
      taskId: TASK_ID,
      sessionId: SESSION_ID,
      state: "off",
    });
  });

  await act(async () => {
    await result.current.mutateAsync({
      taskId: TASK_ID,
      sessionId: OTHER_ID,
      state: "on",
    });
  });
  expect(invalidate).not.toHaveBeenCalled();
  expect(shown()?.tasks[0]?.sessions.map((one) => one.state)).toEqual([
    "off",
    "on",
  ]);

  await act(async () => {
    stopped.resolve(null);
    await stopping;
  });
  expect(invalidate).toHaveBeenCalledExactlyOnceWith({
    queryKey: taskListQuery().queryKey,
  });
});
