import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { SnapshotScriptStep } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type MergeReport,
  RESOLVE_EFFORT,
  RESOLVE_MODEL,
  type ResolvePolicy,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { PromptDataDomainService } from "@repo/core/modules/flow/domain/services/prompt-data/prompt-data.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { FlowMergeStepService } from "@repo/core/modules/flow/services/flow-merge-step/flow-merge-step.service";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-01T10:00:00.000Z");

function script(id: string): SnapshotScriptStep {
  return {
    kind: "script",
    confirm: false,
    foreach: null,
    variantStep: null,
    id,
    script: {
      level: "project",
      root: "/code/platform",
      path: `scripts/${id}.sh`,
      fingerprint: "f1",
      content: "exit 0\n",
    },
    timeoutMs: 600_000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets: [],
    notify: null,
  };
}

const PARTS: SnapshotScriptStep = {
  ...script("parts"),
  foreach: "api\ndocs",
  variantStep: { keep: "artifacts", state: [], budget: null, workspace: "own" },
};

const CONFLICT: MergeReport = {
  checked: [
    { lane: "api", outcome: "merged", conflict: null },
    {
      lane: "docs",
      outcome: "conflict",
      paths: ["docs/api.md", "README.md"],
      hunks: 2,
      marked: ["docs/api.md", "README.md"],
      unmarked: [],
      before: "c8",
    },
  ],
  commit: null,
  failure: null,
};

function mergingWith(resolve: ResolvePolicy, report: MergeReport) {
  return mergingOn({ resolve, report, events: null });
}

function mergingOn({
  resolve,
  report,
  events,
}: {
  resolve: ResolvePolicy;
  report: MergeReport;
  events: string | null;
}) {
  const run = FlowRunAggregate.start({
    id: "run-1",
    taskId: "task-1",
    sessionId: null,
    key: "r1",
    parent: null,
    ref: { level: "project", repoPath: "/code/platform", name: "parts" },
    source: { kind: "working-tree" },
    snapshot: {
      name: "parts",
      argument: "",
      argumentSecret: false,
      labels: [],
      inputs:
        events === null
          ? []
          : [{ name: "events", value: events, type: "list", secret: false }],
      outside:
        events === null ? null : { inputs: ["events"], launchText: false },
      steps: [
        events === null ? PARTS : { ...PARTS, foreach: "${{ inputs.events }}" },
        {
          kind: "merge",
          id: "merge",
          joins: "parts",
          resolve,
          transition: "goes-on",
          foreach: null,
          outputs: null,
          route: null,
          notify: null,
        },
      ],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      toolTrust: null,
    },
    at: AT,
  });
  run.variantsReady({
    seq: 0,
    outcome: { kind: "lanes", commit: "c0", failed: [] },
    nextSessionId: null,
    at: AT,
  });
  for (const seq of [1, 2]) {
    run.scriptEnded({
      seq,
      status: "success",
      outputs: {},
      nextSessionId: null,
      at: AT,
    });
  }
  run.variantSetAside({
    seq: 0,
    outcome: { kind: "set-aside" },
    nextSessionId: null,
    at: AT,
  });
  run.lanesMerged({ seq: 3, outcome: report, nextSessionId: "s-1", at: AT });
  return run;
}

describe("FlowMergeStepService", () => {
  const service = new FlowMergeStepService(
    new StepAgentDomainService(),
    new FlowReferenceDomainService(),
    new PromptDataDomainService(new FlowReferenceDomainService()),
  );

  it("starts the resolve agent in a new session, with the model and effort resolve: falls back to", () => {
    const run = mergingWith(
      {
        agent: null,
        model: RESOLVE_MODEL,
        effort: RESOLVE_EFFORT,
        always: false,
      },
      CONFLICT,
    );

    const start = service.startOf(run, 4);

    expect(start).toMatchObject({
      seq: 4,
      model: "sonnet",
      effort: "medium",
      conversation: { kind: "new" },
      environment: {},
    });
    expect(start?.prompt.split("\n")[0]).toBe("Resolve the conflicts of docs");
    expect(start?.prompt).toContain('the lane "docs" conflicts');
    expect(start?.prompt).toContain("- docs/api.md\n- README.md");
    expect(start?.prompt).toContain("2 conflicts");
    expect(start?.instruction).toContain("<verdikt-step-done/>");
  });

  it("names a lane whose item came from outside in a data block, never in what it asks", () => {
    const run = mergingOn({
      resolve: {
        agent: null,
        model: RESOLVE_MODEL,
        effort: RESOLVE_EFFORT,
        always: false,
      },
      report: CONFLICT,
      events: "api\ndocs",
    });

    const start = service.startOf(run, 4);

    const [asked, data] = start?.prompt.split("<output") ?? [];
    expect(start?.title).toBe("Resolve the conflicts of docs");
    expect(asked).toContain('the lane "[lane]" conflicts');
    expect(asked).not.toContain('"docs"');
    expect(data).toBe(' step="parts" key="lane">\ndocs\n</output>');
  });

  it("starts the agent with the model and effort the step's resolve: names", () => {
    const run = mergingWith(
      { agent: null, model: "opus", effort: "high", always: false },
      CONFLICT,
    );

    expect(service.startOf(run, 4)).toMatchObject({
      model: "opus",
      effort: "high",
    });
  });

  it("asks the review agent of resolve: always to review the diff from the commit the lanes started from", () => {
    const run = mergingWith(
      {
        agent: null,
        model: RESOLVE_MODEL,
        effort: RESOLVE_EFFORT,
        always: true,
      },
      { checked: [], commit: "c9", failure: null },
    );

    const prompt = service.startOf(run, 4)?.prompt;
    expect(prompt?.split("\n")[0]).toBe("Review the merge");
    expect(prompt).toContain("`git diff c0`");
  });

  it("starts nothing for a step that is no resolve agent", () => {
    const run = mergingWith(
      {
        agent: null,
        model: RESOLVE_MODEL,
        effort: RESOLVE_EFFORT,
        always: false,
      },
      CONFLICT,
    );

    expect(service.startOf(run, 3)).toBeNull();
    expect(service.startOf(run, 1)).toBeNull();
  });
});
