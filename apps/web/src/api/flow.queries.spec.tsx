import type {
  FlowList,
  FlowRun,
  FlowRunStepRead,
  WorkflowPhase,
  WorkflowPhases,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  useFlowRun,
  useFlowRunAt,
  useFlows,
  useWorkflowPhases,
  useWorkflowPhasesOf,
} from "~/api/flow.queries";
import { flowListQuery, flowRunQuery } from "~/lib/host-queries";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const REPO_ID = "0190a4c0-0000-7000-8000-0000000000aa";

const host = vi.hoisted(() => ({
  run: vi.fn<(input: { sessionId: string }) => Promise<FlowRun | null>>(),
  list: vi.fn<(input: { repoId: string }) => Promise<FlowList>>(),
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
    flow: {
      run: host.run,
      list: host.list,
      runStep: host.runStep,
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
  suspension: null,
  answer: null,
  paused: false,
  done: false,
  upcoming: 1,
  next: null,
  parent: null,
};

beforeEach(() => {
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
  expect(host.list).toHaveBeenCalledWith({ repoId: REPO_ID });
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
