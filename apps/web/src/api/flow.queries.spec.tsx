import type {
  FlowDeletionRead,
  FlowDetail,
  FlowList,
  FlowRun,
  FlowRunStepRead,
  FlowSummary,
  TaskList,
  TaskRun,
  TaskRuns,
  WorkflowPhase,
  WorkflowPhases,
} from "@repo/sdk";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  useFlow,
  useFlowCatalogFeed,
  useFlowDeletion,
  useFlowRun,
  useFlowRunAt,
  useFlowRunFeed,
  useFlows,
  useLaunchScript,
  useListedTaskRuns,
  usePreloadedFlows,
  useWorkflowPhases,
  useWorkflowPhasesOf,
} from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import {
  flowListQuery,
  flowQuery,
  flowRunQuery,
  stepScriptRunQuery,
  taskListQuery,
} from "~/lib/host-queries";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const REPO_ID = "0190a4c0-0000-7000-8000-0000000000aa";

const EMPTY_LIST: TaskList = {
  tasks: [],
  flowConversations: [],
  toolConversations: [],
};

const host = vi.hoisted(() => ({
  taskList: vi.fn<() => Promise<TaskList>>(),
  get: vi.fn<(input: { id: string }) => Promise<FlowDetail>>(),
  deletion: vi.fn<(input: { id: string }) => Promise<FlowDeletionRead>>(),
  watchRuns:
    vi.fn<
      () => Promise<
        AsyncGenerator<{ sessionId: string | null; taskId: string | null }>
      >
    >(),
  findLaunchScript: vi.fn<() => Promise<{ found: boolean }>>(),
  watchCatalog: vi.fn<() => Promise<AsyncGenerator<Record<string, never>>>>(),
  run: vi.fn<(input: { sessionId: string }) => Promise<FlowRun | null>>(),
  list: vi.fn<(input: { repoId: string }) => Promise<FlowList>>(),
  taskRuns: vi.fn<(input: { taskIds: string[] }) => Promise<TaskRuns>>(),
  runStep:
    vi.fn<
      (input: { runId: string; seq: number }) => Promise<FlowRunStepRead>
    >(),
  workflowPhases:
    vi.fn<(input: { runId: string; seq: number }) => Promise<WorkflowPhases>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    task: { list: () => host.taskList() },
    flow: {
      get: host.get,
      deletion: host.deletion,
      watchRuns: () => host.watchRuns() as never,
      findLaunchScript: host.findLaunchScript,
      watchCatalog: () => host.watchCatalog() as never,
      run: host.run,
      list: host.list,
      runStep: host.runStep,
      taskRuns: host.taskRuns,
      workflowPhases: host.workflowPhases,
    },
  });
});

const RUN: FlowRun = {
  runId: "run-1",
  status: "running",
  flowName: "ship",
  source: null,
  steps: [
    {
      kind: "skill",
      id: "research",
      skill: "research",
      version: null,
      args: null,
      prompt: "/research",
      transition: "waits",
      status: null,
      round: 0,
    },
  ],
  seq: 0,
  stepIndex: 0,
  round: 0,
  missing: [],
  continues: false,
  skipTo: [],
  reruns: [],
  stop: null,
  conflict: null,
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: 1,
  next: null,
  parent: null,
};

function runOfTask(taskId: string): TaskRun {
  return {
    agent: "claude",
    taskId,
    runId: `run-of-${taskId}`,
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
    steps: [],
  };
}

beforeEach(() => {
  host.taskList.mockReset();
  host.run.mockReset();
  host.list.mockReset();
  host.runStep.mockReset();
  host.workflowPhases.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapperOf(queryClient: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

it("keeps the flow run read going when the session view closes before the host answers, and asks nothing when it opens again", async () => {
  const queryClient = newClient();
  const answer = Promise.withResolvers<FlowRun | null>();
  host.run.mockReturnValue(answer.promise);
  const { unmount } = renderHook(() => useFlowRun(SESSION_ID), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(host.run).toHaveBeenCalledTimes(1);
  });

  unmount();
  answer.resolve(null);

  await waitFor(() => {
    expect(
      queryClient.getQueryState(flowRunQuery(SESSION_ID).queryKey)?.status,
    ).toBe("success");
  });
  const { result } = renderHook(() => useFlowRun(SESSION_ID), {
    wrapper: wrapperOf(queryClient),
  });
  expect(result.current).toBeNull();
  expect(host.run).toHaveBeenCalledTimes(1);
});

it("shows the flow run of the session once the host answers", async () => {
  host.run.mockResolvedValue(RUN);
  const { result } = renderHook(() => useFlowRun(SESSION_ID), {
    wrapper: wrapperOf(newClient()),
  });

  await waitFor(() => {
    expect(result.current).toEqual(RUN);
  });
  expect(host.run).toHaveBeenCalledWith({ sessionId: SESSION_ID });
});

it("reads the flow run of a step that has no session through the run and its step", async () => {
  host.runStep.mockResolvedValue({ run: RUN, seq: 0, taskId: "task-1" });
  const { result } = renderHook(
    () => useFlowRunAt({ kind: "step", runId: "run-1", seq: 0 }).run,
    { wrapper: wrapperOf(newClient()) },
  );

  await waitFor(() => {
    expect(result.current).toEqual(RUN);
  });
  expect(host.runStep).toHaveBeenCalledWith({ runId: "run-1", seq: 0 });
  expect(host.run).not.toHaveBeenCalled();
});

it("gives no next step from a run read before it changed, until the read again is in", async () => {
  const queryClient = newClient();
  queryClient.setQueryData(flowRunQuery(SESSION_ID).queryKey, RUN);
  await queryClient.invalidateQueries();
  const answer = Promise.withResolvers<FlowRun | null>();
  host.run.mockReturnValue(answer.promise);
  const { result } = renderHook(
    () => useFlowRunAt({ kind: "session", sessionId: SESSION_ID }),
    { wrapper: wrapperOf(queryClient) },
  );

  expect(result.current.next).toBeUndefined();
  answer.resolve({ ...RUN, next: { kind: "session", sessionId: "next" } });
  await waitFor(() => {
    expect(result.current.next).toEqual({ kind: "session", sessionId: "next" });
  });
});

it("gives no next step once a read again failed, so a run read before the failure is never followed", async () => {
  const queryClient = newClient();
  queryClient.setQueryData(flowRunQuery(SESSION_ID).queryKey, RUN);
  await queryClient.invalidateQueries();
  host.run.mockRejectedValue(new Error("host gone"));
  const { result } = renderHook(
    () => useFlowRunAt({ kind: "session", sessionId: SESSION_ID }),
    { wrapper: wrapperOf(queryClient) },
  );

  await waitFor(() => {
    expect(
      queryClient.getQueryState(flowRunQuery(SESSION_ID).queryKey)?.status,
    ).toBe("error");
  });
  expect(result.current.run).toEqual(RUN);
  expect(result.current.next).toBeUndefined();
});

it("reads again the run a session shows and the script of a step when another run changes", async () => {
  const queryClient = newClient();
  const step = stepScriptRunQuery({ runId: "run-1", seq: 0, attempt: null });
  queryClient.setQueryData(flowRunQuery(SESSION_ID).queryKey, RUN);
  queryClient.setQueryData(step.queryKey, null);
  const over = Promise.withResolvers<void>();
  host.watchRuns.mockResolvedValue(
    (async function* parentMoved() {
      yield { sessionId: null, taskId: null };
      await over.promise;
    })(),
  );

  const { unmount } = renderHook(
    () => {
      useFlowRunFeed();
    },
    { wrapper: wrapperOf(queryClient) },
  );

  await waitFor(() => {
    for (const { queryKey } of [flowRunQuery(SESSION_ID), step]) {
      expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
    }
  });
  unmount();
  over.resolve();
});

const SESSIONS = Array.from({ length: 30 }, (_, at) => `session-${at}`);

async function* toldOf(over: Promise<void>, ...sessionIds: string[]) {
  for (const sessionId of sessionIds) {
    yield await Promise.resolve({ sessionId, taskId: null });
  }
  await over;
}

function followRuns(queryClient: QueryClient) {
  return renderHook(
    () => {
      useTaskList();
      useFlowRunFeed();
      return useFlowRun(SESSION_ID);
    },
    { wrapper: wrapperOf(queryClient) },
  );
}

function clientReadBefore(): QueryClient {
  const queryClient = newClient();
  queryClient.setQueryData(taskListQuery().queryKey, EMPTY_LIST);
  queryClient.setQueryData(flowRunQuery(SESSION_ID).queryKey, RUN);
  host.taskList.mockResolvedValue(EMPTY_LIST);
  host.run.mockResolvedValue(RUN);
  return queryClient;
}

describe("useFlowRunFeed", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the list and the run twice at most for one change told once per session of the run", async () => {
    const queryClient = clientReadBefore();
    const over = Promise.withResolvers<void>();
    host.watchRuns.mockResolvedValue(toldOf(over.promise, ...SESSIONS));
    const first = Promise.withResolvers<TaskList>();
    host.taskList.mockReturnValueOnce(first.promise);

    const { unmount } = followRuns(queryClient);
    await waitFor(() => {
      expect(host.taskList).toHaveBeenCalledTimes(1);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    first.resolve(EMPTY_LIST);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(host.taskList).toHaveBeenCalledTimes(2);
    expect(host.run).toHaveBeenCalledTimes(2);
    unmount();
    over.resolve();
  });

  it("lands the read of a slow run while changes keep coming, then reads it once more", async () => {
    const queryClient = clientReadBefore();
    const slow = Promise.withResolvers<FlowRun | null>();
    host.run.mockReturnValueOnce(slow.promise);
    const moves = [0, 1, 2].map(() => Promise.withResolvers<void>());
    host.watchRuns.mockResolvedValue(
      (async function* moving() {
        for (const move of moves) {
          await move.promise;
          yield { sessionId: SESSION_ID, taskId: null };
        }
        await new Promise(() => undefined);
      })(),
    );
    const { result, unmount } = followRuns(queryClient);
    for (const move of moves) {
      const listed = host.taskList.mock.calls.length;
      move.resolve();
      await waitFor(() => {
        expect(host.taskList.mock.calls.length).toBeGreaterThan(listed);
      });
      await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    }
    expect(host.run).toHaveBeenCalledTimes(1);
    const last = Promise.withResolvers<FlowRun | null>();
    host.run.mockReturnValueOnce(last.promise);

    slow.resolve({ ...RUN, stepIndex: 7 });

    await waitFor(() => {
      expect(result.current?.stepIndex).toBe(7);
    });
    last.resolve({ ...RUN, status: "success" });
    await waitFor(() => {
      expect(result.current?.status).toBe("success");
    });
    expect(host.run).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("reads the list for the last change before it opens a broken stream again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const queryClient = clientReadBefore();
    const reading = Promise.withResolvers<TaskList>();
    host.taskList.mockReturnValueOnce(reading.promise);
    host.watchRuns.mockReset();
    host.watchRuns.mockResolvedValueOnce(
      (async function* breaking() {
        yield* toldOf(Promise.resolve(), "a", "b");
        throw new Error("the stream broke");
      })(),
    );
    host.watchRuns.mockResolvedValue(toldOf(new Promise(() => undefined)));

    const { unmount } = followRuns(queryClient);
    await waitFor(() => {
      expect(host.taskList).toHaveBeenCalledTimes(1);
    });
    expect(host.watchRuns).toHaveBeenCalledTimes(1);
    reading.resolve(EMPTY_LIST);

    await waitFor(() => {
      expect(host.watchRuns).toHaveBeenCalledTimes(2);
    });
    expect(host.taskList).toHaveBeenCalledTimes(2);
    unmount();
  });
});

describe("useFlowRunFeed with the runs of the listed tasks", () => {
  const LISTED = ["a", "b", "c"];

  function followListed(queryClient: QueryClient) {
    return renderHook(
      () => {
        useFlowRunFeed();
        return useListedTaskRuns(LISTED);
      },
      { wrapper: wrapperOf(queryClient) },
    );
  }

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    host.taskList.mockResolvedValue(EMPTY_LIST);
    host.taskRuns.mockReset();
    host.taskRuns.mockImplementation(({ taskIds }) =>
      Promise.resolve({ runs: taskIds.map(runOfTask) }),
    );
    host.watchRuns.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads the runs of the tasks that moved alone", async () => {
    const moved = Promise.withResolvers<void>();
    host.watchRuns.mockResolvedValue(
      (async function* moving() {
        await moved.promise;
        yield { sessionId: null, taskId: "a" };
        yield { sessionId: "of-c", taskId: "c" };
        await new Promise(() => undefined);
      })(),
    );
    const { result, unmount } = followListed(newClient());
    await waitFor(() => {
      expect(result.current).toHaveLength(3);
    });

    moved.resolve();

    await waitFor(() => {
      const named = host.taskRuns.mock.calls.flatMap(
        ([input]) => input.taskIds,
      );
      expect(named).toEqual([...LISTED, "a", "c"]);
    });
    unmount();
  });

  it("shows a change nobody told of when the window comes back after a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    host.watchRuns.mockResolvedValue(toldOf(new Promise(() => undefined)));
    const { result, unmount } = followListed(newClient());
    await waitFor(() => {
      expect(result.current).toHaveLength(3);
      expect(host.watchRuns).toHaveBeenCalled();
    });
    host.taskRuns.mockImplementation(({ taskIds }) =>
      Promise.resolve({
        runs: taskIds.map((id) => ({ ...runOfTask(id), stepIndex: 1 })),
      }),
    );
    vi.advanceTimersByTime(60_000);

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    await waitFor(() => {
      expect(result.current.map(({ stepIndex }) => stepIndex)).toEqual([
        1, 1, 1,
      ]);
    });
    unmount();
    focusManager.setFocused(undefined);
    vi.useRealTimers();
  });

  it("reads the runs of every task when the stream breaks while a run moves", async () => {
    const breaks = Promise.withResolvers<void>();
    host.watchRuns.mockResolvedValueOnce(
      (async function* breaking() {
        await breaks.promise;
        yield { sessionId: null, taskId: "a" };
        throw new Error("the stream broke");
      })(),
    );
    host.watchRuns.mockResolvedValue(toldOf(new Promise(() => undefined)));
    const { result, unmount } = followListed(newClient());
    await waitFor(() => {
      expect(result.current).toHaveLength(3);
    });
    host.taskRuns.mockClear();
    host.taskRuns.mockImplementation(({ taskIds }) =>
      Promise.resolve({
        runs: taskIds.map((id) => ({ ...runOfTask(id), stepIndex: 1 })),
      }),
    );

    breaks.resolve();

    await waitFor(() => {
      expect(host.taskRuns).toHaveBeenCalledWith({ taskIds: LISTED });
      expect(result.current.map(({ stepIndex }) => stepIndex)).toEqual([
        1, 1, 1,
      ]);
    });
    unmount();
  });
});

function listedRuns(...taskIds: string[]) {
  return renderHook(
    ({ ids }) => useListedTaskRuns(ids).map(({ taskId }) => taskId),
    {
      wrapper: wrapperOf(newClient()),
      initialProps: { ids: taskIds },
    },
  );
}

describe("useListedTaskRuns", () => {
  beforeEach(() => {
    host.taskRuns.mockReset();
    host.taskRuns.mockImplementation(({ taskIds }) =>
      Promise.resolve({ runs: taskIds.map(runOfTask) }),
    );
  });

  it("asks nothing again when the same tasks come in another order", async () => {
    const { result, rerender } = listedRuns("a", "b");
    await waitFor(() => {
      expect(result.current).toEqual(["a", "b"]);
    });

    rerender({ ids: ["b", "a"] });

    expect(result.current).toEqual(["a", "b"]);
    expect(host.taskRuns).toHaveBeenCalledOnce();
  });

  it("keeps the runs of the tasks still listed until those of a new one are in, and drops those of a task that left", async () => {
    const { result, rerender } = listedRuns("a", "b");
    await waitFor(() => {
      expect(result.current).toEqual(["a", "b"]);
    });
    const answer = Promise.withResolvers<TaskRuns>();
    host.taskRuns.mockReturnValue(answer.promise);

    rerender({ ids: ["new", "b"] });
    expect(result.current).toEqual(["b"]);

    answer.resolve({ runs: ["b", "new"].map(runOfTask) });
    await waitFor(() => {
      expect(result.current).toEqual(["b", "new"]);
    });
  });

  it("shows no run once no task is listed", async () => {
    const { result, rerender } = listedRuns("a");
    await waitFor(() => {
      expect(result.current).toEqual(["a"]);
    });

    rerender({ ids: [] });

    expect(result.current).toEqual([]);
  });
});

it("keeps the flow list read going when the composer closes before the host answers", async () => {
  const queryClient = newClient();
  const answer = Promise.withResolvers<FlowList>();
  host.list.mockReturnValue(answer.promise);
  const { unmount } = renderHook(() => useFlows(REPO_ID), {
    wrapper: wrapperOf(queryClient),
  });
  await waitFor(() => {
    expect(host.list).toHaveBeenCalledTimes(1);
  });

  unmount();
  answer.resolve({ flows: [] });

  await waitFor(() => {
    expect(
      queryClient.getQueryState(flowListQuery(REPO_ID).queryKey)?.status,
    ).toBe("success");
  });
  expect(host.list).toHaveBeenCalledWith({
    repoId: REPO_ID,
    startRef: null,
    taskId: null,
  });
});

const VERIFY: WorkflowPhase = {
  index: 0,
  title: "Verify",
  status: "running",
  agents: [{ label: "check", status: "running" }],
};

it("reads the phases of a running workflow step again every 3 seconds", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host.workflowPhases.mockResolvedValue({ phases: [VERIFY] });
  const { result } = renderHook(
    () => useWorkflowPhases({ runId: "run-1", seq: 2, running: true }),
    { wrapper: wrapperOf(newClient()) },
  );

  await vi.waitFor(() => {
    expect(result.current).toEqual([VERIFY]);
  });
  expect(host.workflowPhases).toHaveBeenCalledWith({ runId: "run-1", seq: 2 });
  await act(() => vi.advanceTimersByTimeAsync(3000));

  expect(host.workflowPhases).toHaveBeenCalledTimes(2);
});

it("reads the phases of a workflow step that no longer runs once, with no timer", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  host.workflowPhases.mockResolvedValue({ phases: [VERIFY] });
  const { result } = renderHook(
    () => useWorkflowPhases({ runId: "run-1", seq: 2, running: false }),
    { wrapper: wrapperOf(newClient()) },
  );

  await vi.waitFor(() => {
    expect(result.current).toEqual([VERIFY]);
  });
  await act(() => vi.advanceTimersByTimeAsync(10_000));

  expect(host.workflowPhases).toHaveBeenCalledTimes(1);
});

it("reads the phases again once the workflow step stops running", async () => {
  host.workflowPhases.mockResolvedValue({ phases: [VERIFY] });
  const { rerender } = renderHook(
    ({ running }) => useWorkflowPhases({ runId: "run-1", seq: 2, running }),
    { wrapper: wrapperOf(newClient()), initialProps: { running: true } },
  );
  await waitFor(() => {
    expect(host.workflowPhases).toHaveBeenCalledTimes(1);
  });

  rerender({ running: false });

  await waitFor(() => {
    expect(host.workflowPhases).toHaveBeenCalledTimes(2);
  });
});

it("asks nothing and gives no phases without a workflow step", () => {
  const { result } = renderHook(() => useWorkflowPhases(null), {
    wrapper: wrapperOf(newClient()),
  });

  expect(result.current).toEqual([]);
  expect(host.workflowPhases).not.toHaveBeenCalled();
});

it("gives the phases of each workflow step, and none for a step not read yet", async () => {
  host.workflowPhases.mockImplementation(({ seq }) =>
    Promise.resolve({ phases: seq === 2 ? [VERIFY] : [] }),
  );
  const { result } = renderHook(
    () =>
      useWorkflowPhasesOf([
        { runId: "run-1", seq: 2, running: false },
        { runId: "run-1", seq: 3, running: false },
      ]),
    { wrapper: wrapperOf(newClient()) },
  );

  await waitFor(() => {
    expect(result.current({ runId: "run-1", seq: 2 })).toEqual([VERIFY]);
  });
  expect(result.current({ runId: "run-1", seq: 3 })).toEqual([]);
  expect(result.current({ runId: "run-9", seq: 2 })).toEqual([]);
});

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = newClient();
});

afterEach(() => {
  queryClient.clear();
  host.get.mockReset();
});

function wrapper({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function flowsOf(...ids: string[]): FlowSummary[] {
  return ids.map((id) => ({
    id,
    token: `/${id}`,
    name: id,
    description: null,
    level: "project",
    repoPath: "/code/platform",
    stepCount: 1,
    launchAsk: "nothing",
    inputs: [],
    onCheckout: false,
    launchable: true,
    problem: null,
    local: null,
    deletedLocally: false,
    labels: [],
  }));
}

function asked(): string[] {
  return host.get.mock.calls.map(([{ id }]) => id);
}

describe("usePreloadedFlows", () => {
  it("reads the listed flows one after the other, so a picked one shows at once", async () => {
    const first = Promise.withResolvers<FlowDetail>();
    host.get.mockImplementation(({ id }) =>
      id === "ship" ? first.promise : Promise.resolve({ id } as FlowDetail),
    );
    const listed = flowsOf("ship", "review");
    renderHook(
      () => {
        usePreloadedFlows(listed);
      },
      { wrapper },
    );

    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship"]);
    });
    first.resolve({ id: "ship" } as FlowDetail);
    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship", "review"]);
    });

    const { result } = renderHook(() => useFlow("ship"), { wrapper });
    expect(result.current).toEqual({
      flow: { id: "ship" },
      loading: false,
      failed: false,
    });
  });

  it("goes on past a flow it cannot read, and stops once the list is gone", async () => {
    const second = Promise.withResolvers<FlowDetail>();
    host.get.mockImplementation(({ id }) =>
      id === "ship" ? Promise.reject(new Error("gone")) : second.promise,
    );
    const listed = flowsOf("ship", "review", "release");
    const { unmount } = renderHook(
      () => {
        usePreloadedFlows(listed);
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship", "review"]);
    });

    unmount();
    second.resolve({ id: "review" } as FlowDetail);
    await second.promise;
    await Promise.resolve();

    expect(asked()).toEqual(["ship", "review"]);
  });
});

describe("useFlowCatalogFeed", () => {
  it("lists the files Delete touches again on the page left open while they are written", async () => {
    const change = Promise.withResolvers<Record<string, never>>();
    host.watchCatalog.mockResolvedValue(
      (async function* changes() {
        yield await change.promise;
        await new Promise(() => undefined);
      })(),
    );
    const empty = { files: [] };
    const written = {
      files: [
        {
          path: ".verdikt/flows/ship.yaml",
          change: "new" as const,
          digest: "d1",
        },
      ],
    };
    host.deletion.mockResolvedValueOnce(empty);
    host.deletion.mockResolvedValue(written);
    const { result } = renderHook(
      () => {
        useFlowCatalogFeed();
        return useFlowDeletion({ id: "ship", deletable: true });
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(result.current).toEqual(empty.files);
    });

    change.resolve({});

    await vi.waitFor(() => {
      expect(result.current).toEqual(written.files);
    });
  });

  it("tells of a launch.sh the base ref received while the page was open", async () => {
    const change = Promise.withResolvers<Record<string, never>>();
    host.watchCatalog.mockResolvedValue(
      (async function* changes() {
        yield await change.promise;
        await new Promise(() => undefined);
      })(),
    );
    host.findLaunchScript.mockResolvedValueOnce({ found: false });
    host.findLaunchScript.mockResolvedValue({ found: true });
    const { result } = renderHook(
      () => {
        useFlowCatalogFeed();
        return useLaunchScript({ repoId: REPO_ID, startRef: null });
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(result.current.found).toBe(false);
    });

    change.resolve({});

    await vi.waitFor(() => {
      expect(result.current.found).toBe(true);
    });
  });

  it("reads a flow again when the catalog changed while it was still being read ahead", async () => {
    const change = Promise.withResolvers<Record<string, never>>();
    host.watchCatalog.mockResolvedValue(
      (async function* changes() {
        yield await change.promise;
        await new Promise(() => undefined);
      })(),
    );
    const before = Promise.withResolvers<FlowDetail>();
    host.get.mockReturnValueOnce(before.promise);
    host.get.mockResolvedValue({ id: "ship", name: "after" } as FlowDetail);
    const listed = flowsOf("ship");
    renderHook(
      () => {
        useFlowCatalogFeed();
        usePreloadedFlows(listed);
      },
      { wrapper },
    );
    await vi.waitFor(() => {
      expect(asked()).toEqual(["ship"]);
    });

    change.resolve({});
    await vi.waitFor(() => {
      expect(
        queryClient.getQueryState(flowQuery("ship").queryKey)?.fetchStatus,
      ).toBe("idle");
    });
    before.resolve({ id: "ship", name: "before" } as FlowDetail);
    await before.promise;

    const { result } = renderHook(() => useFlow("ship"), { wrapper });
    await vi.waitFor(() => {
      expect(result.current.flow?.name).toBe("after");
    });
  });
});
