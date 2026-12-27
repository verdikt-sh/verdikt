import type { StepScriptRun } from "@repo/sdk";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StepLogBar } from "~/features/task-work/components/step-log-bar";
import { stepScriptWord } from "~/features/task-work/lib/script-end";

function step(over: Partial<StepScriptRun>): StepScriptRun {
  return {
    id: "run-1/1/1",
    runId: "run-1",
    seq: 1,
    attempt: 0,
    script: "scripts/check.sh",
    status: "failed",
    starting: false,
    ending: "code",
    exitCode: 1,
    signal: null,
    pathSeen: null,
    missingCommand: null,
    log: { lines: [], dropped: 0, next: 0 },
    diff: null,
    startedAt: "2026-12-18T10:00:00.000Z",
    endedAt: "2026-12-18T10:00:48.000Z",
    worktree: null,
    port: null,
    ...over,
  };
}

function StepBar({ step: { ending, ...run } }: { step: StepScriptRun }) {
  return (
    <StepLogBar
      ended={ending === null ? null : stepScriptWord({ ending, ...run })}
      startedAt={run.startedAt}
      endedAt={run.endedAt}
    />
  );
}

afterEach(() => {
  vi.useRealTimers();
});

it("says the log only reads, with how the step ended and how long it ran", () => {
  render(<StepBar step={step({})} />);

  expect(screen.getByRole("status")).toHaveTextContent(
    "Read-only log. This step runs a command; there is nothing to answer.",
  );
  expect(screen.getByText("exit 1 · 48s")).toBeInTheDocument();
});

it.each([
  [{ ending: "signal", exitCode: null, signal: "SIGKILL" }, "SIGKILL · 48s"],
  [{ ending: "timeout", exitCode: null }, "timed out · 48s"],
  [{ ending: "untrusted", exitCode: null }, "not trusted · 48s"],
  [{ ending: "worktree-failed", exitCode: null }, "no worktree · 48s"],
  [{ ending: "interrupted", exitCode: null }, "interrupted · 48s"],
  [{ ending: "stopped", exitCode: null }, "stopped · 48s"],
  [{ ending: "code", exitCode: null }, "did not start · 48s"],
  [{ status: "success", ending: "code", exitCode: 0 }, "exit 0 · 48s"],
] as const)("names each ending in a word: %o", (over, shown) => {
  render(<StepBar step={step(over)} />);

  expect(screen.getByText(shown)).toBeInTheDocument();
});

it("counts the seconds of a step still running, with a spinner that pulses when motion is reduced", () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-18T10:00:12.000Z") });
  render(
    <StepBar
      step={step({
        status: "running",
        ending: null,
        exitCode: null,
        endedAt: null,
      })}
    />,
  );

  const aside = screen.getByText("running · 12s");
  expect(aside.innerHTML).toContain("lucide-loader-circle");
  expect(aside.innerHTML).toContain(
    "animate-spin motion-reduce:animate-pulse!",
  );
});
