import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  FLOW_LEVELS,
  RUN_STATUSES,
  type SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { PromptDataDomainService } from "@repo/core/modules/flow/domain/services/prompt-data/prompt-data.domain-service";
import { SnapshotStepsDomainService } from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { FlowRunMapper } from "@repo/core/modules/flow/mappers/flow-run.mapper";
import { flowRunCopiedFromChain } from "@repo/core/test-utils/flow-run-migration-testing";
import { frozenToolStep } from "@repo/core/test-utils/tool-step-testing";
import {
  FLOW_RUN_LEVELS,
  FLOW_RUN_STATUSES as STORED_RUN_STATUSES,
} from "@repo/db/sqlite/tables/flow-run.table";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-03T10:00:00.123Z");
const LATER = new Date("2026-12-03T10:05:00.000Z");
const RUN_ID = "0190a3c2-7b1e-7c00-9000-000000000001";

function storedWith(flowSnapshot: string) {
  return {
    run: {
      id: RUN_ID,
      task_id: "task-1",
      flow_name: "ship",
      flow_level: "project" as const,
      flow_repo_path: "/code/platform",
      flow_source: null,
      flow_snapshot: flowSnapshot,
      status: "running" as const,
      started_at: AT,
      ended_at: null,
      paused_at: null,
      kept_results: null,
      run_key: null,
      version: 1,
      parent_run_id: null,
      parent_seq: null,
      updated_at: AT,
    },
    steps: [
      {
        run_id: RUN_ID,
        seq: 0,
        step_id: "implement",
        round: 0,
        parent_seq: null,
        session_id: "session-0",
        input_json: null,
        output_json: null,
        answer_json: null,
        status: "running" as const,
        started_at: AT,
        attempt: 0,
        exit_code: null,
        signal: null,
        ended_at: null,
        notify_failed_at: null,
        budget_reached_at: null,
        failure: null,
        start_commit: null,
        merge_json: null,
        workflow_run_id: null,
        workflow_session_id: null,
        skipped_at: null,
        skipped_to: null,
      },
    ],
    attempts: [],
  };
}

function stepV1(skill: string) {
  return { skill, transition: "waits", model: "opus", effort: "max" };
}

const SAVED_BEFORE_ARGS = JSON.stringify({
  v: 1,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [
      { ...stepV1("research"), transition: "goes-on", model: "haiku" },
      stepV1("implement"),
    ],
  },
});

const PR_STATUS = {
  level: "project" as const,
  root: "/code/platform",
  path: "scripts/pr-status.sh",
  fingerprint: "f2",
  content: "#!/bin/sh\necho '{}'\n",
};

const SAVED_BEFORE_IDS = JSON.stringify({
  v: 2,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [
      { ...stepV1("implement"), args: "scope $ARGUMENTS" },
      { ...stepV1("implement-2"), args: null },
      { ...stepV1("implement"), args: null },
    ],
  },
});

const BUILD: Extract<SnapshotStep, { kind: "skill" }> = {
  skill: "implement",
  transition: "waits",
  model: "opus",
  effort: "max",
  args: null,
  kind: "skill",
  id: "build",
  outputs: null,
  route: null,
  session: "new",
  foreach: null,
  confirm: false,
  notify: null,
  mcp: [],
  tools: [],
  variantStep: null,
  agent: null,
};

function savedWith(
  steps: readonly unknown[],
  brought: readonly unknown[] = [],
): string {
  return JSON.stringify({
    v: 3,
    value: {
      name: "ship",
      argument: "add a button",
      argumentSecret: false,
      inputs: [],
      launch: null,
      skills: null,
      brought,
      skillVersions: [],
      toolTrust: null,
      steps,
    },
  });
}

const SAVED = savedWith([BUILD]);

describe("FlowRunMapper", () => {
  const mapper = new FlowRunMapper(
    new StepIdDomainService(),
    new FlowReferenceDomainService(),
  );

  it("reads as high an effort a newer version wrote", () => {
    const run = mapper.toDomain(
      storedWith(savedWith([{ ...BUILD, effort: "boundless" }])),
    );

    expect(run.snapshot.steps).toEqual([{ ...BUILD, effort: "high" }]);
  });

  it("names the same run statuses and flow levels as the columns the database checks", () => {
    expect(RUN_STATUSES).toEqual(STORED_RUN_STATUSES);
    expect(FLOW_LEVELS).toEqual(FLOW_RUN_LEVELS);
  });

  it("reads a run saved before steps had args as steps with no args, which still receive the flow's text", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_ARGS));

    expect(
      run.snapshot.steps.map((step) =>
        step.kind === "skill" ? [step.skill, step.args] : [],
      ),
    ).toEqual([
      ["research", null],
      ["implement", null],
    ]);
    expect(
      new FlowExpansionDomainService(
        new FlowInputDomainService(),
        new FlowReferenceDomainService(),
        new SnapshotStepsDomainService(
          new StepIdDomainService(),
          new VariantStepDomainService(),
          new FlowJoinDomainService(),
          new SubFlowDomainService(new FlowReferenceDomainService()),
          new FrozenStepDomainService(),
          new WorkflowStepDomainService(
            new StepAgentDomainService(),
            new FrozenStepDomainService(),
          ),
          new ToolStepDomainService(
            new FlowReferenceDomainService(),
            new FrozenStepDomainService(),
          ),
        ),
        new ItemOverrideDomainService(
          new FlowReferenceDomainService(),
          new VariantStepDomainService(),
          new StepAgentDomainService(),
        ),
        new StepAgentDomainService(),
        new WorkflowStepDomainService(
          new StepAgentDomainService(),
          new FrozenStepDomainService(),
        ),
        new ToolStepDomainService(
          new FlowReferenceDomainService(),
          new FrozenStepDomainService(),
        ),
        new PromptDataDomainService(new FlowReferenceDomainService()),
      ).promptOf(run.snapshot, {
        variants: {},
        index: 1,
        round: 0,
        outputs: {},
        masked: false,
        item: null,
        args: null,
      }),
    ).toBe("/implement add a button");
  });

  it("gives the steps of a run saved before steps had ids the ids the migration gave them", () => {
    const fromV1 = mapper.toDomain(storedWith(SAVED_BEFORE_ARGS));
    const fromV2 = mapper.toDomain(storedWith(SAVED_BEFORE_IDS));

    expect(fromV1.snapshot.steps.map(({ id }) => id)).toEqual([
      "research",
      "implement",
    ]);
    expect(fromV2.snapshot.steps.map(({ kind, id }) => [kind, id])).toEqual([
      ["skill", "implement"],
      ["skill", "implement-2"],
      ["skill", "implement-3"],
    ]);
  });

  it("reads a run a released app saved, at version 2, with every default the flows of steps added since", () => {
    expect(mapper.toDomain(storedWith(SAVED_BEFORE_IDS)).snapshot).toEqual({
      name: "ship",
      argument: "add a button",
      argumentSecret: false,
      inputs: [],
      labels: [],
      launch: null,
      skills: null,
      brought: [],
      skillVersions: [],
      outside: null,
      toolTrust: null,
      steps: [
        { ...BUILD, id: "implement", args: "scope $ARGUMENTS" },
        { ...BUILD, skill: "implement-2", id: "implement-2" },
        { ...BUILD, id: "implement-3" },
      ],
    });
  });

  it("reads a run saved before a flow could trust its tools as one that trusts none, and keeps a trust through a save and a read", () => {
    const before = SAVED.replace(',"toolTrust":null', "");
    const trust = {
      root: "/code/platform",
      confirms: { "clients/find": "once" },
      checked: ["clients/find a"],
      yeses: [
        { root: "/code/platform", script: "flow:project/x", fingerprint: "b" },
      ],
      asks: null,
    };
    const trusting = SAVED.replace(
      '"toolTrust":null',
      `"toolTrust":${JSON.stringify(trust)}`,
    );
    const run = mapper.toDomain(storedWith(trusting));

    expect(before).not.toContain("toolTrust");
    expect(mapper.toDomain(storedWith(before)).snapshot.toolTrust).toBeNull();
    expect(run.snapshot.toolTrust).toEqual(trust);
    expect(
      mapper.toDomain(storedWith(mapper.toPersistence(run).run.flow_snapshot))
        .snapshot.toolTrust,
    ).toEqual(trust);
  });

  it("reads a run saved before a flow had labels as one with none, and keeps them through a save and a read", () => {
    const labels = [
      { key: "client", value: { kind: "input", name: "client" } },
      { key: "owner", value: { kind: "output", step: "a", key: "owner" } },
      { key: "internal", value: { kind: "text", text: null } },
    ];
    const before = SAVED.replace(/"labels":\[\],?/u, "");
    const run = mapper.toDomain(
      storedWith(
        before.replace(
          '"toolTrust":null',
          `"toolTrust":null,"labels":${JSON.stringify(labels)}`,
        ),
      ),
    );

    expect(before).not.toContain("labels");
    expect(mapper.toDomain(storedWith(before)).snapshot.labels).toEqual([]);
    expect(
      mapper.toDomain(storedWith(mapper.toPersistence(run).run.flow_snapshot))
        .snapshot.labels,
    ).toEqual(labels);
  });

  it("keeps what came from outside and the permission cap through a save and a read", () => {
    const outside = { inputs: ["title"], launchText: true };
    const launch = {
      agent: null,
      model: "opus",
      effort: "high",
      serverCode: [],
      permissionMode: "ask",
      permissionCap: "ask",
      fastMode: false,
    };
    const run = mapper.toDomain(
      storedWith(
        SAVED.replace(
          '"toolTrust":null',
          `"toolTrust":null,"outside":${JSON.stringify(outside)}`,
        ).replace(
          /"launch":(?:null|\{[^}]*\})/u,
          () => `"launch":${JSON.stringify(launch)}`,
        ),
      ),
    );

    const { snapshot } = mapper.toDomain(
      storedWith(mapper.toPersistence(run).run.flow_snapshot),
    );
    expect(snapshot).toMatchObject({ outside, launch });
    expect(mapper.toDomain(storedWith(SAVED)).snapshot.outside).toBeNull();
  });

  it("reads a skill step saved before tools: as one that names none", () => {
    const { tools: _tools, ...before } = BUILD;

    expect(
      mapper.toDomain(storedWith(savedWith([before]))).snapshot.steps,
    ).toEqual([BUILD]);
  });

  it("reads the scripts a run brought before tools were, and keeps the text of a brought tool through a save and a read", () => {
    const script = { path: "scripts/check.sh", fingerprint: "a" };
    const tool = {
      path: ".verdikt/tools/find.sh",
      fingerprint: "b",
      content: "echo 1\n",
    };
    const run = mapper.toDomain(storedWith(savedWith([BUILD], [script, tool])));

    expect(run.snapshot.brought).toEqual([script, tool]);
    expect(
      mapper.toDomain(storedWith(mapper.toPersistence(run).run.flow_snapshot))
        .snapshot.brought,
    ).toEqual([script, tool]);
  });

  it("keeps a tool step, its tool's version and its values through a save and a read", () => {
    const steps = [
      frozenToolStep("find", {
        given: { kind: "named", values: { client: "Ada", tags: ["new"] } },
        confirm: true,
      }),
      frozenToolStep("stats", {
        given: { kind: "arguments", values: ["--limit", "10"] },
      }),
    ];

    const run = mapper.toDomain(storedWith(savedWith(steps)));

    expect(run.snapshot.steps).toEqual(steps);
    expect(
      mapper.toDomain(storedWith(mapper.toPersistence(run).run.flow_snapshot))
        .snapshot.steps,
    ).toEqual(steps);
  });

  it("keeps the snapshot, the source and the steps through a save and a read", () => {
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "base", ref: "origin/main", commit: "abc123" },
      snapshot: mapper.toDomain(storedWith(SAVED_BEFORE_IDS)).snapshot,
      at: AT,
    });
    run.advance({ fromSeq: 0, nextSessionId: "session-1", at: LATER });

    const rows = mapper.toPersistence(run);
    const again = mapper.toDomain(rows);

    expect(again.snapshot).toEqual(run.snapshot);
    expect(again.source).toEqual(run.source);
    expect(again.status).toBe("running");
    expect(
      again.steps.map((step) => [
        step.seq,
        step.stepId,
        step.sessionId,
        step.status,
      ]),
    ).toEqual([
      [0, "implement", "session-0", "success"],
      [1, "implement-2", "session-1", "running"],
    ]);
    expect(
      rows.steps.map((step) => [step.input_json, step.output_json]),
    ).toEqual([
      [null, null],
      [null, null],
    ]);
  });

  it("reads a source saved at version 1, and saves one read in a worktree at the next version", () => {
    const launched = {
      kind: "base",
      ref: "origin/main",
      commit: "abc123",
    } as const;
    const stored = storedWith(SAVED_BEFORE_IDS);
    const before = mapper.toDomain({
      ...stored,
      run: {
        ...stored.run,
        flow_source: JSON.stringify({ v: 1, value: launched }),
      },
    });
    expect(before.source).toEqual(launched);

    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: before.ref,
      source: { kind: "worktree", launched },
      snapshot: before.snapshot,
      at: AT,
    });
    const rows = mapper.toPersistence(run);

    expect(JSON.parse(rows.run.flow_source ?? "")).toMatchObject({ v: 2 });
    expect(mapper.toDomain(rows).source).toEqual(run.source);
  });

  it("keeps why a step failed and the commit its variants start from through a save and a read", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_IDS));
    run.steps[0]?.fails("Git could not snapshot the worktree.", LATER);
    run.steps[0]?.startsFrom("c0", LATER);

    const again = mapper.toDomain(mapper.toPersistence(run));

    expect(
      again.steps.map(({ failure, startCommit }) => [failure, startCommit]),
    ).toEqual([["Git could not snapshot the worktree.", "c0"]]);
  });

  it("keeps through a save and a read that the resolve session of a merge took work again, so its next check still reads the files anew", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_IDS));
    run.steps[0]?.merged({ checked: [], commit: null, failure: null }, LATER);
    run.steps[0]?.mergeReopens(LATER);

    const again = mapper.toDomain(mapper.toPersistence(run));

    expect(again.steps[0]?.mergeAttempt()).toBe("0-1");
    expect(again.steps[0]?.merge).toEqual({
      checked: [],
      commit: null,
      failure: null,
    });
  });

  it("reads a step saved before merge steps with no merge report, and keeps the report of a merge step through a save and a read", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_IDS));
    const before = run.steps.map(({ merge }) => merge);
    run.steps[0]?.merged(
      {
        checked: [
          {
            lane: "api",
            outcome: "merged",
            conflict: {
              paths: ["src/app.ts"],
              hunks: 2,
              marked: ["src/app.ts"],
              unmarked: [],
            },
          },
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["docs/api.md"],
            hunks: 1,
            marked: ["docs/api.md"],
            unmarked: [],
            before: "c2",
          },
          { lane: "web", outcome: "left-out", conflict: null },
        ],
        commit: null,
        failure: "markers",
      },
      LATER,
    );

    const rows = mapper.toPersistence(run);
    const again = mapper.toDomain(rows);

    expect(before).toEqual([null]);
    expect(rows.steps[0]?.merge_json).toContain('"v":2');
    expect(again.steps.map(({ merge }) => merge)).toEqual([
      {
        checked: [
          {
            lane: "api",
            outcome: "merged",
            conflict: {
              paths: ["src/app.ts"],
              hunks: 2,
              marked: ["src/app.ts"],
              unmarked: [],
            },
          },
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["docs/api.md"],
            hunks: 1,
            marked: ["docs/api.md"],
            unmarked: [],
            before: "c2",
          },
          { lane: "web", outcome: "left-out", conflict: null },
        ],
        commit: null,
        failure: "markers",
      },
    ]);
  });

  it("reads a merge report saved before the versions to choose as one with nothing to choose", () => {
    const run = mapper.toDomain(storedWith(SAVED));
    const rows = mapper.toPersistence(run);
    const old = JSON.stringify({
      v: 1,
      value: {
        checked: [
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["logo.svg"],
            hunks: 0,
            before: "c2",
          },
        ],
        commit: null,
        failure: null,
      },
    });

    const again = mapper.toDomain({
      ...rows,
      steps: rows.steps.map((step) => ({ ...step, merge_json: old })),
    });

    expect(again.steps[0]?.merge?.checked).toEqual([
      {
        lane: "docs",
        outcome: "conflict",
        paths: ["logo.svg"],
        hunks: 0,
        marked: ["logo.svg"],
        unmarked: [],
        before: "c2",
      },
    ]);
  });

  it("keeps the variants of a step, their budget and their own workspace, through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const variantStep = {
      keep: "artifacts" as const,
      state: [],
      budget: null,
      workspace: "own" as const,
    };
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: null,
      snapshot: { ...snapshot, steps: [{ ...BUILD, variantStep }] },
      at: AT,
    });

    expect(
      mapper.toDomain(mapper.toPersistence(run)).snapshot.steps[0],
    ).toMatchObject({ variantStep });
  });

  it("keeps the input a restarted step was given and the run's pause through a save and a read", () => {
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: null,
      snapshot: mapper.toDomain(storedWith(SAVED_BEFORE_IDS)).snapshot,
      at: AT,
    });
    run.replyEnded({ seq: 0, marker: false, at: LATER });
    run.restart({
      index: 0,
      args: "try the other fix",
      nextSessionId: "session-1",
      at: LATER,
    });
    run.pause(LATER);

    const again = mapper.toDomain(mapper.toPersistence(run));

    expect(again.steps.map(({ args }) => args)).toEqual([
      null,
      "try the other fix",
    ]);
    expect(again.pausedAt).toEqual(LATER);
  });

  it("keeps a route through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const [skill] = snapshot.steps;
    const route = {
      answer: { step: "build", key: "outcome" },
      next: {
        kind: "table" as const,
        edges: [
          { answer: "fail", to: { kind: "step" as const, id: "build" } },
          { answer: "pass", to: { kind: "end" as const } },
          { answer: "ok", to: { kind: "below" as const } },
        ],
      },
      max: 3,
    };
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        ...snapshot,
        steps: skill === undefined ? [] : [{ ...skill, route }],
      },
      at: new Date("2026-12-01T10:00:00.000Z"),
    });

    expect(
      mapper.toDomain(mapper.toPersistence(run)).snapshot.steps[0]?.route,
    ).toEqual(route);
  });

  it("keeps the session a skill step plays in through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "skill" ? { ...step, session: "fork" as const } : step,
        ),
      },
      at: AT,
    });

    expect(
      mapper
        .toDomain(mapper.toPersistence(run))
        .snapshot.steps.map((step) => step.kind === "skill" && step.session),
    ).toEqual(["fork"]);
  });

  it("keeps a frozen script and a step without a session through a save and a read", () => {
    const [skill] = mapper.toDomain(storedWith(SAVED)).snapshot.steps;
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        name: "ship",
        argument: "add a button",
        argumentSecret: false,
        labels: [],
        inputs: [],
        steps: [
          ...(skill === undefined ? [] : [skill]),
          {
            kind: "script",
            notify: null,
            confirm: false,
            foreach: null,
            variantStep: null,
            id: "check",
            script: {
              level: "project",
              root: "/code/platform",
              path: "scripts/check.sh",
              fingerprint: "f1",
              content: "#!/bin/sh\nexit 1\n",
            },
            timeoutMs: 90_000,
            transition: "goes-on",
            outputs: null,
            route: null,
            secrets: ["SLACK_BOT_TOKEN"],
          },
        ],
        launch: {
          agent: null,
          permissionMode: "accept-edits",
          fastMode: true,
          model: null,
          effort: null,
          serverCode: [],
          permissionCap: null,
        },
        skills: null,
        brought: [],
        skillVersions: [],
        toolTrust: null,
        outside: null,
      },
      at: AT,
    });
    run.advance({ fromSeq: 0, nextSessionId: null, at: LATER });
    run.scriptEnded({
      seq: 1,
      status: "failed",
      nextSessionId: null,
      outputs: { pr_url: "https://example.test/pr/1", outcome: "red" },
      at: LATER,
    });

    const rows = mapper.toPersistence(run);
    const again = mapper.toDomain(rows);

    expect(again.snapshot).toEqual(run.snapshot);
    expect(
      again.steps.map(({ seq, sessionId, outputs }) => [
        seq,
        sessionId,
        outputs,
      ]),
    ).toEqual([
      [0, "session-0", {}],
      [1, null, { pr_url: "https://example.test/pr/1", outcome: "red" }],
    ]);
    expect(rows.steps.map(({ output_json }) => output_json)).toEqual([
      null,
      expect.stringContaining('"pr_url":"https://example.test/pr/1"'),
    ]);
  });

  it("keeps a foreach step's list and each item run through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "ask" ||
          step.kind === "choose" ||
          step.kind === "merge" ||
          step.kind === "flow"
            ? step
            : { ...step, foreach: '[{"label":"react","version":"19"}, "zod"]' },
        ),
      },
      at: AT,
    });

    const rows = mapper.toPersistence(run);
    const again = mapper.toDomain(rows);

    expect(again.snapshot).toEqual(run.snapshot);
    expect(
      again.steps.map(({ seq, parentSeq, sessionId, items, item }) => [
        seq,
        parentSeq,
        sessionId,
        items,
        item,
      ]),
    ).toEqual([
      [0, null, null, [{ label: "react", version: "19" }, "zod"], null],
      [
        1,
        0,
        "session-0",
        null,
        { index: 0, value: { label: "react", version: "19" } },
      ],
    ]);
  });

  it("keeps an output's frozen refresh script and whether it is shown through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      sessionId: "session-0",
      parent: null,
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        ...snapshot,
        steps: snapshot.steps.map((step) =>
          step.kind === "ask" ||
          step.kind === "choose" ||
          step.kind === "merge" ||
          step.kind === "flow"
            ? step
            : {
                ...step,
                outputs: [
                  {
                    key: "pr_url",
                    type: "url" as const,
                    required: true,
                    secret: false,
                    refresh: PR_STATUS,
                    show: false,
                  },
                ],
              },
        ),
      },
      at: AT,
    });

    const again = mapper.toDomain(mapper.toPersistence(run));

    expect(again.snapshot).toEqual(run.snapshot);
  });

  it("keeps a question and an approval through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: { kind: "working-tree" },
      snapshot: {
        ...snapshot,
        steps: [
          ...snapshot.steps.map((step) =>
            step.kind === "ask" ? step : { ...step, confirm: true },
          ),
          {
            kind: "ask",
            notify: null,
            id: "decide",
            question: "Which scope?",
            fields: [
              {
                name: "scope",
                type: "choice",
                label: "Scope",
                required: true,
                options: ["api", "web"],
              },
            ],
            transition: "goes-on",
            foreach: null,
            outputs: null,
            route: null,
          },
        ],
      },
      at: AT,
    });

    const again = mapper.toDomain(mapper.toPersistence(run));

    expect(again.snapshot).toEqual(run.snapshot);
  });

  it("keeps the MCP servers and the agent of a skill step through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const linear = {
      kind: "remote" as const,
      name: "linear",
      origin: "project" as const,
      url: "https://mcp.linear.app/mcp",
    };
    const run = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: null,
      sessionId: "session-0",
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: null,
      snapshot: {
        ...snapshot,
        steps: [{ ...BUILD, mcp: [linear], agent: "codex" }],
      },
      at: AT,
    });

    expect(
      mapper
        .toDomain(mapper.toPersistence(run))
        .snapshot.steps.map((step) =>
          step.kind === "skill" ? [step.agent, step.mcp] : null,
        ),
    ).toEqual([["codex", [linear]]]);
  });

  it("keeps a flow: step, its frozen sub-flow and the run's parent through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const [frozen] = snapshot.steps;
    const final: SnapshotStep = {
      kind: "flow",
      variantStep: null,
      id: "final",
      flow: {
        ref: { level: "personal", repoPath: null, name: "final" },
        source: { kind: "working-tree" },
        inputs: [],
        skillVersions: [],
        toolTrust: null,
        requires: ["gh"],
        steps: frozen === undefined || frozen.kind === "flow" ? [] : [frozen],
      },
      argument: "${{ item }}",
      transition: "goes-on",
      foreach: '["a", "b"]',
      outputs: null,
      route: null,
      notify: null,
    };
    const child = FlowRunAggregate.start({
      id: RUN_ID,
      taskId: "task-1",
      parent: { runId: "parent-run", seq: 3 },
      sessionId: null,
      ref: { level: "project", repoPath: "/code/platform", name: "ship" },
      source: null,
      snapshot: { ...snapshot, steps: [...snapshot.steps, final] },
      at: AT,
    });

    const again = mapper.toDomain(mapper.toPersistence(child));

    expect(again.snapshot.steps.at(-1)).toEqual(final);
    expect(again.parent()).toEqual({ runId: "parent-run", seq: 3 });
    expect(mapper.toPersistence(child).run).toMatchObject({
      parent_run_id: "parent-run",
      parent_seq: 3,
    });
  });

  it("keeps a choose: step, its notify: script and who answered through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED));
    const notify = {
      script: {
        level: "project" as const,
        root: "/code/platform",
        path: "scripts/slack.sh",
        fingerprint: "sha256:abc",
        content: "#!/bin/sh\ncat\n",
      },
      with: { channel: "#ship" },
      secrets: ["SLACK_WEBHOOK"],
    };
    const stored = storedWith(
      JSON.stringify({
        v: 3,
        value: {
          ...snapshot,
          steps: [
            ...snapshot.steps,
            {
              kind: "choose",
              id: "pick",
              variants: "build",
              question: "Which one goes on?",
              judge: { step: "judge", key: null },
              decides: false,
              transition: "goes-on",
              foreach: null,
              outputs: null,
              route: null,
              notify,
            },
          ],
        },
      }),
    );
    const answered = {
      ...stored,
      steps: stored.steps.map((step) => ({
        ...step,
        answer_json: JSON.stringify({
          v: 1,
          value: {
            kind: "script",
            by: "@ana",
            via: "Slack #ship",
            note: null,
            script: "scripts/slack.sh",
            at: AT.toISOString(),
          },
        }),
        notify_failed_at: LATER,
      })),
    };

    const run = mapper.toDomain(answered);
    const again = mapper.toPersistence(run);

    expect(run.snapshot.steps[1]).toMatchObject({ kind: "choose", notify });
    expect(run.stepAt(0)?.answer).toEqual({
      kind: "script",
      by: "@ana",
      via: "Slack #ship",
      note: null,
      script: "scripts/slack.sh",
      at: AT,
    });
    expect(mapper.toDomain(again).snapshot).toEqual(run.snapshot);
    expect(again.steps[0]).toMatchObject({ notify_failed_at: LATER });
    expect(mapper.toDomain(again).stepAt(0)?.answer).toEqual(
      run.stepAt(0)?.answer,
    );
  });

  it("gives it the session kept with it, or the step's own when the row was written before one was kept", () => {
    const row = storedWith(SAVED_BEFORE_IDS);
    const keptBy = (workflow_session_id: string | null) =>
      mapper.toDomain({
        ...row,
        steps: row.steps.map((step) => ({
          ...step,
          workflow_run_id: "wf_1",
          workflow_session_id,
        })),
      }).steps[0]?.workflowRun;

    expect(keptBy("session-9")).toEqual({
      sessionId: "session-9",
      runId: "wf_1",
    });
    expect(keptBy(null)).toEqual({ sessionId: "session-0", runId: "wf_1" });
  });
});

describe("FlowRunMapper, on a run the migration copied from a chain of steps", () => {
  it("gives each copied step the id its snapshot's upgrade gives that step, each repeated skill suffixed with the first number free, even past a skill named like a suffixed id", async () => {
    const stored = await flowRunCopiedFromChain([
      "implement",
      "review",
      "implement",
      "implement-2",
      "implement",
    ]);
    const run = new FlowRunMapper(
      new StepIdDomainService(),
      new FlowReferenceDomainService(),
    ).toDomain(stored);

    expect(
      stored.steps
        .toSorted((a, b) => a.seq - b.seq)
        .map(({ seq, step_id }) => [seq, step_id]),
    ).toEqual([
      [0, "implement"],
      [1, "review"],
      [2, "implement-2"],
      [3, "implement-2-2"],
      [4, "implement-3"],
    ]);
    expect(run.steps.map(({ seq, stepId }) => [seq, stepId])).toEqual(
      run.snapshot.steps.map(({ id }, seq) => [seq, id]),
    );
  });
});
