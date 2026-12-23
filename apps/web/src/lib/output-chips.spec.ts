import type { StepOutput, StepWithRuns, TaskRun } from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  outputLabel,
  outputLink,
  shownOutputsByTask,
  shownOutputsOf,
  stepOutputsOf,
} from "~/lib/output-chips";

function output(partial: Partial<StepOutput> & { key: string }): StepOutput {
  return {
    key: partial.key,
    value: partial.value ?? "value",
    type: partial.type ?? "text",
    refresh: partial.refresh ?? null,
    show: partial.show ?? true,
  };
}

function runOf({
  runId,
  taskId,
  key,
}: {
  runId: string;
  taskId: string;
  key: string;
}): TaskRun {
  return {
    agent: "claude",
    taskId,
    runId,
    flowName: "ship",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: "success",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    steps: [],
    outputs: [{ ...output({ key }), seq: 0, stepId: "a", stepIndex: 0 }],
  };
}

describe("outputLabel", () => {
  it("shortens a link to its host and path, a file to its name, a text to its first line", () => {
    expect(
      outputLabel(
        output({
          key: "pr_url",
          type: "url",
          value: "https://github.com/acme/app/pull/482/",
        }),
      ),
    ).toBe("github.com/acme/app/pull/482");
    expect(
      outputLabel(
        output({ key: "report", type: "file", value: "out/reports/run.html" }),
      ),
    ).toBe("run.html");
    expect(
      outputLabel(
        output({ key: "notes", type: "summary", value: "  Fixed it\nMore" }),
      ),
    ).toBe("Fixed it");
  });

  it("cuts a long text with an ellipsis", () => {
    expect(
      outputLabel(output({ key: "notes", value: "a".repeat(60) })),
    ).toHaveLength(32);
  });
});

describe("outputLink", () => {
  it("opens only http and https links", () => {
    expect(
      outputLink(output({ key: "u", type: "url", value: "https://x.dev/a" })),
    ).toBe("https://x.dev/a");
    expect(
      outputLink(
        output({ key: "u", type: "url", value: "file:///etc/passwd" }),
      ),
    ).toBeNull();
    expect(
      outputLink(output({ key: "t", type: "text", value: "https://x.dev" })),
    ).toBeNull();
  });
});

describe("shownOutputsOf", () => {
  it("keeps the outputs a flow shows in the header, with the run they belong to", () => {
    const run: TaskRun = {
      agent: "claude",
      taskId: "task",
      runId: "run",
      flowName: "ship",
      number: 1,
      keptFrom: null,
      numbered: false,
      status: "running",
      stop: null,
      paused: false,
      stepIndex: 2,
      stepCount: 3,
      steps: [],
      outputs: [
        {
          ...output({ key: "pr_url" }),
          seq: 4,
          stepId: "open-pr",
          stepIndex: 2,
        },
        {
          ...output({ key: "draft", show: false }),
          seq: 4,
          stepId: "open-pr",
          stepIndex: 2,
        },
      ],
    };
    expect(shownOutputsOf(run)).toEqual([
      {
        runId: "run",
        seq: 4,
        stepId: "open-pr",
        stepIndex: 2,
        output: output({ key: "pr_url" }),
      },
    ]);
  });
});

describe("shownOutputsByTask", () => {
  it("takes the outputs of each task's last run", () => {
    const byTask = shownOutputsByTask([
      runOf({ runId: "old", taskId: "t1", key: "first" }),
      runOf({ runId: "new", taskId: "t1", key: "second" }),
      runOf({ runId: "other", taskId: "t2", key: "third" }),
    ]);
    expect(byTask.get("t1")?.map((entry) => entry.output.key)).toEqual([
      "second",
    ]);
    expect(byTask.get("t2")?.map((entry) => entry.runId)).toEqual(["other"]);
  });
});

describe("stepOutputsOf", () => {
  it("takes every output of the step's last round, hidden ones too", () => {
    const step: StepWithRuns = {
      agent: null,
      id: "open-pr",
      does: "Opens the pull request",
      next: [],
      status: "success",
      session: null,
      max: null,
      stepRuns: [1, 5].map((seq, round) => ({
        agent: null,
        workflow: null,
        seq,
        stepId: "open-pr",
        round,
        looped: false,
        earlierSessionIds: [],
        attempts: [],
        kept: false,
        variants: null,
        keepFailure: null,
        status: "success",
        target: { kind: "step", runId: "run", seq },
        item: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        outputs: [output({ key: `pr_${String(round)}`, show: false })],
        answer: null,
        startedAt: "2026-12-18T10:00:00.000Z",
        endedAt: "2026-12-18T10:01:00.000Z",
      })),
    };
    expect(stepOutputsOf({ runId: "run", step, stepIndex: 3 })).toEqual([
      {
        runId: "run",
        seq: 5,
        stepId: "open-pr",
        stepIndex: 3,
        output: output({ key: "pr_1", show: false }),
      },
    ]);
  });
});
