import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  FlowLevel,
  ScriptPresence,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowWorkflowStep } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import type { WorkflowEnd } from "@repo/core/modules/session/domain/session/session.types";
import { describe, expect, it } from "vitest";

const workflowSteps = new WorkflowStepDomainService(
  new StepAgentDomainService(),
  new FrozenStepDomainService(),
);

const deep: FlowWorkflowStep = {
  kind: "workflow",
  id: null,
  workflow: "ship-deep",
  args: null,
  agent: null,
  model: null,
  effort: null,
  foreach: null,
  place: null,
  route: null,
};

function reasonOf({
  step,
  presence,
  level = "project",
}: {
  step: FlowWorkflowStep;
  presence: ScriptPresence | null;
  level?: FlowLevel;
}): string | null {
  const path = workflowSteps.pathOf({ workflow: step.workflow, level });
  return (
    workflowSteps.loadProblemOf(step, {
      index: 1,
      level,
      scripts: new Map(presence === null ? [] : [[path, presence]]),
    })?.reason ?? null
  );
}

const COPY = "/data/workflows/run-1-2/ship-deep.js";

const AT = new Date("2026-01-01T00:00:00Z");

interface PlayedRun {
  seq: number;
  stepId: string;
  sessionId: string | null;
  workflowRunId: string | null;
}

function played({
  seq,
  stepId,
  sessionId,
  workflowRunId,
}: PlayedRun): StepRunEntity {
  const step = StepRunEntity.start({
    runId: "run-1",
    seq,
    stepId,
    round: seq,
    sessionId,
    args: null,
    at: AT,
    items: null,
    suspended: false,
  });
  if (workflowRunId !== null) {
    step.runsWorkflow(workflowRunId, AT);
  }
  return step;
}

function seen(end: WorkflowEnd, finished = true) {
  return workflowSteps.outputOf({ workflow: "ship-deep", end, finished });
}

describe("WorkflowStepDomainService", () => {
  it("finds the workflow of a project flow in its flows folder, and the one of a personal flow beside it", () => {
    expect([
      workflowSteps.pathOf({ workflow: "ship-deep", level: "project" }),
      workflowSteps.pathOf({ workflow: "ship-deep", level: "personal" }),
      workflowSteps.pathOf({ workflow: "ship-deep", level: "organisation" }),
    ]).toEqual([
      ".verdikt/flows/ship-deep.js",
      "flows/ship-deep.js",
      "flows/ship-deep.js",
    ]);
  });

  it("accepts a workflow step whose file is there and whose agent runs workflows", () => {
    expect(
      workflowSteps.loadProblemOf(
        { ...deep, agent: "claude" },
        {
          index: 1,
          level: "project",
          scripts: new Map([[".verdikt/flows/ship-deep.js", "file"]]),
        },
      ),
    ).toBeNull();
  });

  it("refuses, in order, a name that is not a file name, an agent that can't run a workflow, then a missing or odd file", () => {
    expect({
      name: reasonOf({
        step: { ...deep, workflow: "../ship", agent: "codex" },
        presence: "file",
      }),
      hidden: reasonOf({
        step: { ...deep, workflow: ".ship" },
        presence: "file",
      }),
      agent: reasonOf({
        step: { ...deep, agent: "codex" },
        presence: "missing",
      }),
      missing: reasonOf({ step: deep, presence: null }),
      link: reasonOf({ step: deep, presence: "link" }),
      other: reasonOf({ step: deep, presence: "other" }),
      personal: reasonOf({
        step: deep,
        presence: "missing",
        level: "personal",
      }),
    }).toEqual({
      name: "Step 2 runs the workflow ../ship, but a workflow name is a file name of the flows folder: no space, no /, and it does not start with . or __.",
      hidden:
        "Step 2 runs the workflow .ship, but a workflow name is a file name of the flows folder: no space, no /, and it does not start with . or __.",
      agent:
        "Step 2 runs the workflow ship-deep, but Codex can't run a workflow; only Claude does. Use a sub-flow (flow:), whose steps each pick their agent.",
      missing:
        "Step 2 runs the workflow ship-deep, but .verdikt/flows/ship-deep.js is missing.",
      link: "Step 2 runs the workflow ship-deep, but .verdikt/flows/ship-deep.js is a symbolic link; a workflow: step runs a regular file.",
      other:
        "Step 2 runs the workflow ship-deep, but .verdikt/flows/ship-deep.js is not a regular file.",
      personal:
        "Step 2 runs the workflow ship-deep, but flows/ship-deep.js is missing.",
    });
  });

  it("checks the name and the agent of a workflow step without its file, where the file is not read", () => {
    expect([
      workflowSteps.problemOf({ step: deep, index: 1 }),
      workflowSteps.problemOf({ step: { ...deep, agent: "codex" }, index: 1 }),
    ]).toEqual([
      null,
      "Step 2 runs the workflow ship-deep, but Codex can't run a workflow; only Claude does. Use a sub-flow (flow:), whose steps each pick their agent.",
    ]);
  });

  it("asks Claude to run the copy with the step's args, and only then to write the marker", () => {
    const instruction = workflowSteps.instructionOf({
      workflow: "ship-deep",
      copy: COPY,
      args: 'the "login" page',
      resumeFromRunId: null,
    });

    expect(instruction).toContain(`scriptPath "${COPY}"`);
    expect(instruction).toContain('args "the \\"login\\" page"');
    expect(instruction).toContain("<verdikt-step-done/>");
    expect(instruction).toContain("ship-deep");
  });

  it("asks Claude to run the copy with no args when the step gives none", () => {
    const instruction = workflowSteps.instructionOf({
      workflow: "ship-deep",
      copy: COPY,
      args: null,
      resumeFromRunId: null,
    });

    expect(instruction).toContain(`scriptPath "${COPY}" and no args`);
    expect(instruction).not.toContain('args "');
  });

  it("keeps a text result as it is, and writes any other result as JSON", () => {
    expect([
      seen({ kind: "completed", result: "3 pages shipped" }),
      seen({ kind: "completed", result: { pages: [1, 2], done: true } }),
    ]).toEqual([
      { kind: "result", value: "3 pages shipped" },
      { kind: "result", value: '{"pages":[1,2],"done":true}' },
    ]);
  });

  it("takes the result of a completed workflow even before the agent says it is over", () => {
    expect(seen({ kind: "completed", result: "done" }, false)).toEqual({
      kind: "result",
      value: "done",
    });
  });

  it("fails a finished workflow that stopped, that returned nothing, whose end can't be read or that still runs, saying why", () => {
    expect([
      seen({ kind: "stopped", status: "failed" }),
      seen({ kind: "completed", result: null }),
      seen({ kind: "unreadable", reason: "its summary is not JSON" }),
      seen({ kind: "running" }),
    ]).toEqual([
      {
        kind: "failed",
        reason:
          "The workflow ship-deep returned no result: it ended with status failed.",
      },
      { kind: "failed", reason: "The workflow ship-deep returned no result." },
      {
        kind: "failed",
        reason:
          "The workflow ship-deep returned no result: its summary is not JSON.",
      },
      {
        kind: "failed",
        reason: "The workflow ship-deep returned no result: it still runs.",
      },
    ]);
  });

  it("waits, until the agent says the workflow is over, for a workflow that runs, stopped or can't be read yet", () => {
    expect([
      seen({ kind: "running" }, false),
      seen({ kind: "stopped", status: "paused" }, false),
      seen({ kind: "unreadable", reason: "it has no summary yet" }, false),
    ]).toEqual([{ kind: "running" }, { kind: "running" }, { kind: "running" }]);
  });

  it("resumes, on a Retry, the conversation and the workflow run of the step run retried", () => {
    const steps = [
      played({ seq: 0, stepId: "deep", sessionId: "s0", workflowRunId: "r0" }),
      played({ seq: 1, stepId: "deep", sessionId: "s1", workflowRunId: "r1" }),
    ];

    expect(workflowSteps.resumeOf(steps, { kind: "retry", seq: 0 })).toEqual({
      sessionId: "s0",
      runId: "r0",
    });
  });

  it("resumes, on a Restart, the last step run of the step that started a workflow run", () => {
    const steps = [
      played({ seq: 0, stepId: "deep", sessionId: "s0", workflowRunId: "r0" }),
      played({ seq: 1, stepId: "deep", sessionId: "s1", workflowRunId: "r1" }),
      played({ seq: 2, stepId: "deep", sessionId: "s2", workflowRunId: null }),
      played({
        seq: 3,
        stepId: "review",
        sessionId: "s3",
        workflowRunId: "r3",
      }),
    ];

    expect(
      workflowSteps.resumeOf(steps, { kind: "restart", stepId: "deep" }),
    ).toEqual({ sessionId: "s1", runId: "r1" });
  });

  it("resumes nothing when no step run of the step started a workflow run, or kept its session", () => {
    const steps = [
      played({ seq: 0, stepId: "deep", sessionId: "s0", workflowRunId: null }),
      played({ seq: 1, stepId: "plan", sessionId: null, workflowRunId: "r1" }),
    ];

    expect([
      workflowSteps.resumeOf(steps, { kind: "retry", seq: 0 }),
      workflowSteps.resumeOf(steps, { kind: "restart", stepId: "deep" }),
      workflowSteps.resumeOf(steps, { kind: "restart", stepId: "plan" }),
      workflowSteps.resumeOf(steps, { kind: "retry", seq: 7 }),
    ]).toEqual([null, null, null, null]);
  });

  it("asks Claude to resume the earlier workflow run, and to run it afresh if there is nothing to resume", () => {
    const instruction = workflowSteps.instructionOf({
      workflow: "ship-deep",
      copy: COPY,
      args: "deep",
      resumeFromRunId: "wf_r1",
    });

    expect(instruction).toContain(
      `scriptPath "${COPY}" and args "deep" and resumeFromRunId "wf_r1"`,
    );
    expect(instruction).toContain("nothing to resume");
    expect(instruction).toContain("without resumeFromRunId");
    expect(instruction).toContain("<verdikt-step-done/>");
  });

  it("does not ask for a resume when there is no earlier workflow run", () => {
    expect(
      workflowSteps.instructionOf({
        workflow: "ship-deep",
        copy: COPY,
        args: null,
        resumeFromRunId: null,
      }),
    ).not.toContain("resumeFromRunId");
  });
});
