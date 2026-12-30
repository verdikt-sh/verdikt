import type {
  StepScriptRead,
  StepsOfRunRead,
  ToolCall,
  ToolCallChange,
} from "@repo/sdk";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ARCHIVED_TASK,
  ARCHIVED_TASK_ID,
  openArchivedPage,
} from "~/__tests__/archived-pages";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { toolCall } from "~/__tests__/tools";
import { ArchivedStepContainer } from "~/features/task-work/archived-step.container";

const host = vi.hoisted(() => ({
  step: vi.fn<(input: unknown) => Promise<StepScriptRead>>(),
  stepsOfRun: vi.fn<() => Promise<StepsOfRunRead>>(),
  calls: vi.fn<() => ToolCall[]>(),
  watchCall: vi.fn<() => AsyncGenerator<ToolCallChange>>(),
  watchStep: vi.fn<() => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    archive: { task: () => Promise.resolve(ARCHIVED_TASK) },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
    flow: { stepsOfRun: () => host.stepsOfRun() },
    tool: {
      taskCalls: () => Promise.resolve({ calls: host.calls() }),
      watchTaskCalls: () => new Promise(() => undefined),
      watchCall: () => Promise.resolve(host.watchCall()) as never,
    },
    script: {
      step: (input) => host.step(input),
      watchStep: () => host.watchStep(),
    },
  });
});

const TOOL_RUN: NonNullable<StepsOfRunRead> = {
  startedAt: "2026-11-12T10:00:00.000Z",
  inputs: [],
  source: null,
  steps: [
    {
      id: "collect",
      kind: "tool",
      does: "",
      next: [],
      status: "success",
      session: null,
      max: null,
      agent: null,
      stepRuns: [
        {
          seq: 0,
          stepId: "collect",
          round: 0,
          looped: false,
          status: "success",
          target: { kind: "step", runId: "run-1", seq: 0 },
          earlierSessionIds: [],
          item: null,
          kept: false,
          variants: null,
          keepFailure: null,
          lane: null,
          workspace: "shared",
          merge: null,
          join: null,
          resolving: null,
          agent: null,
          workflow: null,
          outputs: [],
          answer: null,
          startedAt: "2026-11-12T10:00:00.000Z",
          endedAt: "2026-11-12T10:00:41.000Z",
          attempts: [],
        },
      ],
    },
  ],
};

function openStep(): void {
  openArchivedPage({
    at: "/archived/tasks/$archivedTaskId/runs/$runId/steps/$seq",
    path: `/archived/tasks/${ARCHIVED_TASK_ID}/runs/run-1/steps/0`,
    screen: <ArchivedStepContainer />,
  });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollTo = () => undefined;
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(900);
  }
  host.step.mockReset();
  host.stepsOfRun.mockReset().mockResolvedValue(null);
  host.calls.mockReset().mockReturnValue([]);
  host.watchCall.mockReset();
  host.watchStep.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows the log of a step and how it ended, and follows nothing", async () => {
  host.step.mockResolvedValue({
    id: "script-1",
    runId: "run-1",
    seq: 0,
    attempt: 0,
    script: ".verdikt/collect.sh",
    status: "success",
    starting: false,
    ending: "code",
    exitCode: 0,
    signal: null,
    pathSeen: null,
    missingCommand: null,
    log: {
      lines: [{ n: 0, stream: "out", text: "12 rows collected" }],
      dropped: 0,
      next: 1,
    },
    diff: null,
    startedAt: "2026-11-12T10:00:00.000Z",
    endedAt: "2026-11-12T10:00:41.000Z",
    worktree: "/worktrees/rename",
    port: null,
  });

  openStep();

  const log = await screen.findByRole("log");
  expect(log).toHaveTextContent("12 rows collected");
  expect(log).not.toHaveTextContent("/worktrees/rename");
  expect(screen.getByText("exit 0 · 41s")).toBeVisible();
  expect(host.watchStep).not.toHaveBeenCalled();
});

it("says when nothing was kept of the step", async () => {
  host.step.mockResolvedValue(null);

  openStep();

  expect(
    await screen.findByText("Verdikt kept nothing of this step on this Mac."),
  ).toBeVisible();
});

it("shows what the tool of a step printed, and how it ended", async () => {
  const call = toolCall({
    name: "clients/collect",
    caller: {
      kind: "flow",
      runId: "run-1",
      stepSeq: 0,
      attempt: 0,
      flow: "report",
      taskId: ARCHIVED_TASK_ID,
    },
    startedAt: "2026-11-12T10:00:00.000Z",
    endedAt: "2026-11-12T10:00:41.000Z",
  });
  host.stepsOfRun.mockResolvedValue(TOOL_RUN);
  host.calls.mockReturnValue([call]);
  host.watchCall.mockImplementation(async function* () {
    yield {
      call,
      lines: [{ n: 0, stream: "out", text: "12 rows collected" }],
      dropped: 0,
      next: 1,
    };
  });

  openStep();

  expect(await screen.findByText("12 rows collected")).toBeVisible();
  expect(screen.getByRole("log")).toHaveTextContent(
    "verdikt tool run clients/collect",
  );
  expect(screen.getByText("exit 0 · 41s")).toBeVisible();
});

it("says when nothing was kept of the run of a tool", async () => {
  host.stepsOfRun.mockResolvedValue(TOOL_RUN);

  openStep();

  expect(
    await screen.findByText("Verdikt kept nothing of this step on this Mac."),
  ).toBeVisible();
});
