import type { StepScriptRead } from "@repo/sdk";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  ARCHIVED_TASK,
  ARCHIVED_TASK_ID,
  openArchivedPage,
} from "~/__tests__/archived-pages";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ArchivedStepContainer } from "~/features/task-work/archived-step.container";

const host = vi.hoisted(() => ({
  step: vi.fn<(input: unknown) => Promise<StepScriptRead>>(),
  watchStep: vi.fn<() => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    archive: { task: () => Promise.resolve(ARCHIVED_TASK) },
    flow: { stepsOfRun: () => Promise.resolve(null) },
    script: {
      step: (input) => host.step(input),
      watchStep: () => host.watchStep(),
    },
  });
});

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
