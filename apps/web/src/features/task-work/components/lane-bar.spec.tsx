import type { StepRun, StepsOfRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { LaneBar } from "~/features/task-work/components/lane-bar";

const host = vi.hoisted(() => ({
  stepsOfRun: vi.fn<(input: { runId: string }) => Promise<StepsOfRun | null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { stepsOfRun: host.stepsOfRun } });
});

function stepRun(seq: number, more: Partial<StepRun>): StepRun {
  return {
    seq,
    stepId: "parts",
    workflow: null,
    round: 0,
    looped: false,
    earlierSessionIds: [],
    attempts: [],
    kept: false,
    variants: null,
    keepFailure: null,
    status: more.status ?? "running",
    target: { kind: "step", runId: "run-1", seq },
    item: more.item ?? null,
    lane: more.lane ?? null,
    workspace: more.workspace ?? "shared",
    merge: null,
    join: null,
    resolving: null,
    agent: null,
    outputs: [],
    answer: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: more.endedAt ?? null,
  };
}

function stepsWith(...stepRuns: StepRun[]): StepsOfRun {
  return {
    startedAt: "2026-12-18T10:00:00.000Z",
    source: null,
    inputs: [],
    steps: [
      {
        id: "parts",
        agent: null,
        kind: "script",
        does: "scripts/dev.sh",
        next: [],
        status: "running",
        session: null,
        max: null,
        stepRuns,
      },
    ],
  };
}

beforeEach(() => {
  host.stepsOfRun.mockReset();
});

function renderBar(seq: number) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <LaneBar runId="run-1" seq={seq} />
    </QueryClientProvider>,
  );
}

it("names the lane worktree a step run plays in, and the port its dev server listens on", async () => {
  host.stepsOfRun.mockResolvedValue(
    stepsWith(
      stepRun(1, {
        item: { index: 0, count: 2, label: "api" },
        lane: { worktree: "parts-api", port: 3100 },
        workspace: "own",
        merge: null,
        join: null,
        agent: null,
      }),
      stepRun(2, {
        item: { index: 1, count: 2, label: "ui" },
        lane: { worktree: "parts-ui", port: 3110 },
        workspace: "own",
        merge: null,
        join: null,
        agent: null,
      }),
    ),
  );

  renderBar(2);

  const lane = await screen.findByRole("region", { name: "Lane worktree" });
  expect(lane).toHaveTextContent("parts-ui");
  expect(lane).toHaveTextContent("VERDIKT_PORT=3110");
});

it("says the lane worktree is not there yet before it is made", async () => {
  host.stepsOfRun.mockResolvedValue(
    stepsWith(
      stepRun(1, {
        item: { index: 0, count: 1, label: "api" },
        lane: { worktree: null, port: null },
        workspace: "own",
        merge: null,
        join: null,
        agent: null,
      }),
    ),
  );

  renderBar(1);

  const lane = await screen.findByRole("region", { name: "Lane worktree" });
  expect(lane).toHaveTextContent("Its own worktree is being made");
});

it("says the lane worktree is gone once the lane ended, not that it is being made", async () => {
  host.stepsOfRun.mockResolvedValue(
    stepsWith(
      stepRun(1, {
        item: { index: 0, count: 1, label: "api" },
        lane: { worktree: null, port: null },
        workspace: "own",
        status: "success",
        endedAt: "2026-12-18T10:05:00.000Z",
      }),
    ),
  );

  renderBar(1);

  const lane = await screen.findByRole("region", { name: "Lane worktree" });
  expect(lane).toHaveTextContent("Its own worktree was removed");
  expect(lane).not.toHaveTextContent("being made");
});

it("shows nothing for a step run in the task's worktree", async () => {
  host.stepsOfRun.mockResolvedValue(stepsWith(stepRun(0, {})));

  renderBar(0);

  await vi.waitFor(() => {
    expect(host.stepsOfRun).toHaveBeenCalled();
  });
  expect(
    screen.queryByRole("region", { name: "Lane worktree" }),
  ).not.toBeInTheDocument();
});
