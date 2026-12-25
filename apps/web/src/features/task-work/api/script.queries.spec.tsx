import type { ScriptRun, ScriptRunChange } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { useScriptRun } from "~/features/task-work/api/script.queries";

const host = vi.hoisted(() => ({
  get: vi.fn<(input: unknown) => Promise<unknown>>(),
  watchRun: vi.fn<(input: unknown) => Promise<AsyncIterable<unknown>>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    script: {
      get: (input: unknown) => host.get(input),
      watchRun: (input: unknown) => host.watchRun(input),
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
