import type { FlowRunStepRead, TaskRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { useStepVariants } from "~/api/variant.queries";

const host = vi.hoisted(() => ({
  taskRuns: vi.fn<() => Promise<{ runs: TaskRun[] }>>(),
  runStep: vi.fn<() => Promise<FlowRunStepRead>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { taskRuns: host.taskRuns, runStep: host.runStep } });
});

const DIR = ".verdikt/runs/ship-1/try";

type RunVariant = NonNullable<TaskRun["steps"][number]["variants"]>[number];

function variantOf(label: string, at: number): RunVariant {
  return {
    rank: at + 1,
    label,
    skill: "implement",
    model: null,
    status: "success",
    kept: at === 0 ? "kept" : "not-kept",
    seq: at,
    failure: null,
    budget: null,
    budgetReached: false,
    worktree: null,
    dir: `${DIR}/${label}`,
    documents: null,
  };
}

it("still knows every variant of a step once its choice is answered, so the reader goes from one to the other", async () => {
  const variants = ["careful", "terse"].map(variantOf);
  host.taskRuns.mockResolvedValue({
    runs: [
      {
        taskId: "t",
        runId: "run-1",
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        status: "success",
        stop: null,
        paused: false,
        stepIndex: 1,
        stepCount: 1,
        outputs: [],
        agent: "claude",
        steps: variants.map(({ label }, seq) => ({
          seq,
          stepId: "try",
          round: 0,
          looped: false,
          earlierSessionIds: [],
          kept: false,
          item: { index: seq, count: 2, label },
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          agent: null,
          keepFailure: null,
          workflow: null,
          variants,
          status: "success",
          target: { kind: "session", sessionId: label },
          sub: null,
        })),
      },
    ],
  });
  const client = new QueryClient();
  const { result } = renderHook(() => useStepVariants("t"), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });

  await vi.waitFor(() => {
    expect(result.current).toEqual([
      { label: "careful", rank: null, dir: `${DIR}/careful` },
      { label: "terse", rank: null, dir: `${DIR}/terse` },
    ]);
  });
  expect(host.runStep).not.toHaveBeenCalled();
});
