import type { StepAttempt, StepRun, StepsOfRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { AttemptsRow } from "~/features/task-work/components/attempts-row";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";

const host = vi.hoisted(() => ({
  stepsOfRun: vi.fn<(input: { runId: string }) => Promise<StepsOfRun | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { stepsOfRun: host.stepsOfRun } });
});

function played(attempt: number, sessionId: string | null): StepAttempt {
  return {
    attempt,
    sessionId,
    status: "failed",
    failure: null,
    exitCode: 1,
    signal: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:02.000Z",
  };
}

function ranStep(attempts: StepAttempt[]): StepsOfRun {
  const sessionId = attempts.at(-1)?.sessionId ?? null;
  const stepRun: StepRun = {
    agent: sessionId === null ? null : "claude",
    workflow: null,
    seq: 0,
    stepId: "check",
    round: 0,
    looped: false,
    earlierSessionIds: [],
    attempts,
    kept: false,
    variants: null,
    keepFailure: null,
    status: "failed",
    target:
      sessionId === null
        ? { kind: "step", runId: "run-1", seq: 0 }
        : { kind: "session", sessionId },
    item: null,
    lane: null,
    workspace: "shared",
    merge: null,
    join: null,
    resolving: null,
    outputs: [],
    answer: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:30.000Z",
  };
  return {
    startedAt: "2026-12-18T10:00:00.000Z",
    source: null,
    inputs: [],
    steps: [
      {
        agent: null,
        id: "check",
        kind: "script",
        does: "scripts/check.sh",
        next: [],
        status: "failed",
        session: null,
        max: null,
        stepRuns: [stepRun],
      },
    ],
  };
}

function renderRow({
  attempt = null,
  sessionId = null,
}: { attempt?: number | null; sessionId?: string | null } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={queryClient}>
          <AttemptsRow
            taskId={TASK_ID}
            runId="run-1"
            seq={0}
            attempt={attempt}
            sessionId={sessionId}
          />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  return {
    state: () => router.state.location,
  };
}

beforeEach(() => {
  host.stepsOfRun.mockReset();
});

it("lists the attempts of a script in a row, marks the last one, and opens an earlier one at its own address", async () => {
  host.stepsOfRun.mockResolvedValue(
    ranStep([played(0, null), played(1, null)]),
  );
  const { state } = renderRow();

  const row = await screen.findByRole("navigation", { name: "Attempts" });
  expect(row).toHaveTextContent("Attempt 1Attempt 2");
  expect(screen.getByRole("link", { name: "Attempt 2" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const first = screen.getByRole("link", { name: "Attempt 1" });
  expect(first).not.toHaveAttribute("aria-current");
  fireEvent.click(first);

  await vi.waitFor(() => {
    expect(state().pathname).toBe(`/tasks/${TASK_ID}/runs/run-1/steps/0`);
  });
  expect(state().search).toEqual({ attempt: 0 });
});

it("marks the earlier attempt of an agent whose session is shown", async () => {
  host.stepsOfRun.mockResolvedValue(
    ranStep([played(0, "s-first"), played(1, "s-second")]),
  );
  renderRow({ sessionId: "s-first" });

  expect(
    await screen.findByRole("link", { name: "Attempt 1" }),
  ).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Attempt 2" })).toHaveAttribute(
    "href",
    `/tasks/${TASK_ID}/sessions/s-second`,
  );
});

it("shows no row for a step that took one attempt", async () => {
  host.stepsOfRun.mockResolvedValue(ranStep([played(0, null)]));
  renderRow();

  await vi.waitFor(() => {
    expect(host.stepsOfRun).toHaveBeenCalledWith({ runId: "run-1" });
  });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
});
