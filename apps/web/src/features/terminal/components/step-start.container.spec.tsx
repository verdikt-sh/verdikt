import { ORPCError } from "@orpc/client";
import type { FlowRunChange } from "@repo/sdk";
import type { TerminalHandle } from "@repo/sdk/terminal-channel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

const WAITING: FlowRunChange = {
  sessionId: SESSION_ID,
  stepStartWaiting: true,
};

const host = vi.hoisted(() => {
  const state = {
    open: vi.fn<(options: unknown) => Promise<unknown>>(),
    changes: [] as FlowRunChange[],
    drained: false,
    watchRuns,
  };
  function markDrained(): void {
    state.drained = true;
  }
  async function* watchRuns(): AsyncGenerator<FlowRunChange> {
    yield* state.changes;
    markDrained();
    await new Promise(() => undefined);
  }
  return state;
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    { flow: { watchRuns: () => Promise.resolve(host.watchRuns() as never) } },
    { openHostTerminal: (options: unknown) => host.open(options) as never },
  );
});

function fakeHandle(terminalId: string): TerminalHandle {
  return {
    terminalId,
    input: vi.fn(),
    acknowledge: vi.fn(),
    setVisible: vi.fn(),
    resize: vi.fn(async () => undefined),
    onOutput: () => () => undefined,
    onSnapshot: () => () => undefined,
    onExit: () => () => undefined,
    onLost: () => () => undefined,
    close: async () => undefined,
  };
}

beforeEach(() => {
  sessionStorage.clear();
  vi.resetModules();
  host.open.mockReset();
  host.open.mockResolvedValue(fakeHandle("t1"));
  host.changes = [];
  host.drained = false;
});

async function settled(): Promise<void> {
  await vi.waitFor(() => {
    expect(host.drained).toBe(true);
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function renderFeed(): Promise<void> {
  const { useFlowRunFeed } = await import("~/api/flow.queries");
  const { StepStartContainer } =
    await import("~/features/terminal/step-start.container");
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  function Feed() {
    useFlowRunFeed();
    return <StepStartContainer />;
  }
  render(
    <QueryClientProvider client={queryClient}>
      <Feed />
    </QueryClientProvider>,
  );
}

it("starts the step start a session waits for, whether or not its terminal is shown", async () => {
  host.changes = [WAITING];

  await renderFeed();

  await vi.waitFor(() => {
    expect(host.open).toHaveBeenCalledExactlyOnceWith({
      program: "claude",
      sessionId: SESSION_ID,
      taskId: null,
      cwd: null,
      cols: 80,
      rows: 24,
    });
  });
});

it("starts nothing when no step start waits", async () => {
  host.changes = [{ sessionId: SESSION_ID, stepStartWaiting: false }];

  await renderFeed();

  await settled();
  expect(host.open).not.toHaveBeenCalled();
});

it("starts a waiting step start once when it is told twice while its claude opens", async () => {
  host.open.mockReturnValue(new Promise(() => undefined));
  host.changes = [WAITING, WAITING];

  await renderFeed();

  await settled();
  expect(host.open).toHaveBeenCalledOnce();
});

it("leaves no refusal when the host already runs the claude of the step", async () => {
  host.open.mockRejectedValue(
    new ORPCError("SESSION.ALREADY_RUNNING", {
      message: "SESSION.ALREADY_RUNNING",
    }),
  );
  host.changes = [WAITING];

  await renderFeed();

  await settled();
  expect(host.open).toHaveBeenCalledOnce();
  const { useTerminalEnding } =
    await import("~/features/terminal/stores/terminal");
  expect(
    renderHook(() => useTerminalEnding(SESSION_ID)).result.current,
  ).toBeUndefined();
});
