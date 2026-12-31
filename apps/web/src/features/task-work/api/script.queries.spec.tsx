import type { ScriptRun, ScriptRunChange, StepScriptRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  useScriptRun,
  useStepScriptRun,
} from "~/features/task-work/api/script.queries";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchRun: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
  step: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchStep: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    script: {
      get: (input: unknown) => host.get(input),
      watchRun: (input: unknown) => host.watchRun(input),
      step: (input: unknown) => host.step(input),
      watchStep: (input: unknown) => host.watchStep(input),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

function run(over: Partial<ScriptRun>): ScriptRun {
  return {
    taskId: TASK_ID,
    script: "launch",
    repoName: "platform",
    worktree: "~/Verdikt/worktrees/platform/fix-the-login",
    file: ".verdikt/launch.sh",
    port: 4310,
    state: { status: "running", question: null, runningSince: null, end: null },
    lines: [],
    dropped: 0,
    next: 0,
    ...over,
  };
}

function lines(from: number, count: number): ScriptRunChange["lines"] {
  return Array.from({ length: count }, (_, index) => ({
    n: from + index,
    stream: "out" as const,
    text: `line ${String(from + index)}`,
  }));
}

async function* changes(...sent: ScriptRunChange[]) {
  for (const change of sent) {
    yield await Promise.resolve(change);
  }
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  host.get.mockReset();
  host.watchRun.mockReset();
  host.step.mockReset();
  host.watchStep.mockReset();
});

it("reads the run once, then writes what changes into it, keeping the last 5000 lines", async () => {
  host.get.mockResolvedValue(run({ lines: lines(0, 2), next: 2 }));
  host.watchRun.mockResolvedValue(
    changes(
      {
        state: null,
        port: null,
        lines: lines(1, 5001),
        dropped: 0,
        next: 5002,
      },
      {
        state: {
          status: "passed",
          question: null,
          runningSince: null,
          end: null,
        },
        port: null,
        lines: [],
        dropped: 0,
        next: 5002,
      },
    ),
  );

  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper,
    },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.state.status).toBe("passed");
  });
  expect(host.get).toHaveBeenCalledTimes(1);
  expect(host.watchRun).toHaveBeenCalledTimes(1);
  expect(host.watchRun).toHaveBeenCalledWith({
    taskId: TASK_ID,
    script: "launch",
    after: 2,
  });
  const data = result.current.data;
  expect(data?.lines).toHaveLength(5000);
  expect([data?.lines[0]?.n, data?.dropped, data?.next]).toEqual([2, 2, 5002]);
});

it("takes the port a change brings, and keeps the one it knows otherwise", async () => {
  host.get.mockResolvedValue(
    run({
      port: null,
      state: {
        status: "starting",
        question: null,
        runningSince: null,
        end: null,
      },
    }),
  );
  host.watchRun.mockResolvedValue(
    changes(
      {
        state: {
          status: "running",
          question: null,
          runningSince: null,
          end: null,
        },
        port: 4310,
        lines: [],
        dropped: 0,
        next: 0,
      },
      {
        state: {
          status: "passed",
          question: null,
          runningSince: null,
          end: null,
        },
        port: null,
        lines: [],
        dropped: 0,
        next: 0,
      },
    ),
  );

  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper,
    },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.state.status).toBe("passed");
  });
  expect(result.current.data?.port).toBe(4310);
});

it("reads the run again, and follows it from there, when its stream breaks", async () => {
  host.get
    .mockResolvedValueOnce(run({}))
    .mockResolvedValueOnce(run({ lines: lines(0, 3), next: 3 }));
  host.watchRun.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce(
    changes({
      state: {
        status: "passed",
        question: null,
        runningSince: null,
        end: null,
      },
      port: null,
      lines: lines(3, 1),
      dropped: 0,
      next: 4,
    }),
  );

  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper,
    },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.state.status).toBe("passed");
  });
  expect(host.get).toHaveBeenCalledTimes(2);
  expect(host.watchRun).toHaveBeenLastCalledWith({
    taskId: TASK_ID,
    script: "launch",
    after: 3,
  });
  expect(result.current.data?.lines.map((line) => line.n)).toEqual([
    0, 1, 2, 3,
  ]);
});

it("follows nothing for a run that is not under way", async () => {
  host.get.mockResolvedValue(
    run({
      state: {
        status: "declined",
        question: null,
        runningSince: null,
        end: null,
      },
    }),
  );

  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper,
    },
  );

  await vi.waitFor(() => {
    expect(result.current.data?.state.status).toBe("declined");
  });
  expect(host.watchRun).not.toHaveBeenCalled();
});

it("reads the run once when the screen showing it gives way to another while the read is under way", async () => {
  const read = Promise.withResolvers<unknown>();
  host.get.mockReturnValue(read.promise);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const shared = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  const { unmount } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper: shared,
    },
  );
  await vi.waitFor(() => {
    expect(host.get).toHaveBeenCalledTimes(1);
  });
  unmount();
  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper: shared,
    },
  );
  read.resolve(
    run({
      state: {
        status: "waiting",
        question: null,
        runningSince: null,
        end: null,
      },
    }),
  );

  await vi.waitFor(() => {
    expect(result.current.data?.state.status).toBe("waiting");
  });
  expect(host.get).toHaveBeenCalledTimes(1);
});

it("keeps what the script wrote when an older read of the run lands just before its end", async () => {
  const olderRead = Promise.withResolvers<unknown>();
  const end = Promise.withResolvers<null>();
  host.get.mockResolvedValueOnce(run({})).mockReturnValue(olderRead.promise);
  async function* written() {
    yield await Promise.resolve({
      state: null,
      port: null,
      lines: lines(0, 3),
      dropped: 0,
      next: 3,
    });
    await end.promise;
    yield {
      state: {
        status: "failed",
        question: null,
        runningSince: null,
        end: null,
      },
      port: null,
      lines: [],
      dropped: 0,
      next: 3,
    };
  }
  host.watchRun.mockImplementation(() => Promise.resolve(written()));
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await vi.waitFor(() => {
    expect(result.current.data?.lines).toHaveLength(3);
  });

  const reading = queryClient.invalidateQueries();
  olderRead.resolve(run({}));
  await reading;
  end.resolve(null);

  await vi.waitFor(() => {
    expect(result.current.data?.state.status).toBe("failed");
  });
  expect(result.current.data?.lines.map((line) => line.n)).toEqual([0, 1, 2]);
});

it("shows the log of the second run when the script runs again elsewhere while the first run is followed", async () => {
  const again = Promise.withResolvers<unknown>();
  const late = Promise.withResolvers<null>();
  host.get.mockResolvedValueOnce(run({})).mockReturnValue(again.promise);
  async function* first() {
    yield await Promise.resolve({
      state: null,
      port: null,
      lines: lines(0, 10),
      dropped: 0,
      next: 10,
    });
    await late.promise;
    yield {
      state: run({}).state,
      port: null,
      lines: [],
      dropped: 0,
      next: 10,
    };
  }
  host.watchRun
    .mockImplementationOnce(() => Promise.resolve(first()))
    .mockImplementation(() =>
      Promise.resolve(
        changes({
          state: null,
          port: null,
          lines: [{ n: 0, stream: "out", text: "second run" }],
          dropped: 0,
          next: 1,
        }),
      ),
    );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderHook(
    () => useScriptRun({ taskId: TASK_ID, script: "launch" }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await vi.waitFor(() => {
    expect(result.current.data?.lines).toHaveLength(10);
  });

  const reading = queryClient.invalidateQueries();
  again.resolve(run({}));
  late.resolve(null);
  await reading;

  await vi.waitFor(() => {
    expect(result.current.data?.lines).toEqual([
      expect.objectContaining({ n: 0, text: "second run" }),
    ]);
  });
  expect(host.watchRun).toHaveBeenLastCalledWith(
    expect.objectContaining({ after: 0 }),
  );
});

it("keeps what the script of a step wrote when an older read of it lands just before its end", async () => {
  const step: StepScriptRun = {
    id: "0190a4c0-0000-7000-8000-0000000000aa",
    runId: "0190a4c0-0000-7000-8000-0000000000bb",
    seq: 1,
    attempt: 1,
    script: "check",
    status: "running",
    starting: false,
    ending: null,
    exitCode: null,
    signal: null,
    pathSeen: null,
    missingCommand: null,
    log: { lines: [], dropped: 0, next: 0 },
    diff: null,
    startedAt: "2026-12-30T10:00:00.000Z",
    endedAt: null,
    worktree: null,
    port: null,
  };
  const olderRead = Promise.withResolvers<unknown>();
  const end = Promise.withResolvers<null>();
  host.step.mockResolvedValueOnce(step).mockReturnValue(olderRead.promise);
  async function* written() {
    yield await Promise.resolve({
      ...step,
      log: { lines: lines(0, 3), dropped: 0, next: 3 },
    });
    await end.promise;
    yield {
      ...step,
      status: "failed",
      log: { lines: [], dropped: 0, next: 3 },
    };
  }
  host.watchStep.mockImplementation(() => Promise.resolve(written()));
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderHook(
    () =>
      useStepScriptRun(
        { runId: step.runId, seq: 1, attempt: 1 },
        { stepRuns: true },
      ),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );
  await vi.waitFor(() => {
    expect(result.current.script?.log.lines).toHaveLength(3);
  });

  const reading = queryClient.invalidateQueries();
  olderRead.resolve(step);
  await reading;
  end.resolve(null);

  await vi.waitFor(() => {
    expect(result.current.script?.status).toBe("failed");
  });
  expect(result.current.script?.log.lines.map((line) => line.n)).toEqual([
    0, 1, 2,
  ]);
});
