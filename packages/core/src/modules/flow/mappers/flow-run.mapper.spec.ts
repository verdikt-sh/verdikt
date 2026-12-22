import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  FLOW_EVENT_TYPES,
  RUN_STATUSES,
  type SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import { FlowJoinDomainService } from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { SnapshotStepsDomainService } from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { SubFlowDomainService } from "@repo/core/modules/flow/domain/services/sub-flow/sub-flow.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { FlowRunMapper } from "@repo/core/modules/flow/mappers/flow-run.mapper";
import { flowRunCopiedFromChain } from "@repo/core/test-utils/flow-run-migration-testing";
import { FLOW_EVENT_TYPES as STORED_EVENT_TYPES } from "@repo/db/sqlite/tables/flow-event.table";
import { FLOW_RUN_STATUSES as STORED_RUN_STATUSES } from "@repo/db/sqlite/tables/flow-run.table";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-03T10:00:00.123Z");
const LATER = new Date("2026-12-03T10:05:00.000Z");
const RUN_ID = "0190a3c2-7b1e-7c00-9000-000000000001";
const REF = { level: "project", repoPath: "/code/platform", name: "ship" };

function storedWith(flowSnapshot: string) {
  return {
    run: {
      id: RUN_ID,
      task_id: "task-1",
      flow_name: "ship",
      flow_ref: JSON.stringify({ v: 1, value: REF }),
      flow_source: null,
      flow_snapshot: flowSnapshot,
      status: "running" as const,
      started_at: AT,
      ended_at: null,
      paused_at: null,
      kept_results: null,
      run_key: null,
      parent_run_id: null,
      parent_seq: null,
      created_at: AT,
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
        rerun_at: null,
        ended_at: null,
        notify_failed_at: null,
        budget_reached_at: null,
        failure: null,
        start_commit: null,
        merge_json: null,
        workflow_run_id: null,
      },
    ],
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

const SAVED_BEFORE_SCRIPTS = JSON.stringify({
  v: 3,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [{ ...stepV1("implement"), args: null, kind: "skill", id: "build" }],
  },
});

const SAVED_BEFORE_SECRETS = JSON.stringify({
  v: 7,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [
      {
        kind: "script",
        notify: null,
        id: "check",
        script: {
          level: "project",
          root: "/code/platform",
          path: "scripts/check.sh",
          fingerprint: "f1",
          content: "#!/bin/sh\nexit 0\n",
        },
        timeoutMs: 90_000,
        transition: "goes-on",
        outputs: null,
        route: null,
      },
    ],
    launch: null,
  },
});

const PR_STATUS = {
  level: "project" as const,
  root: "/code/platform",
  path: "scripts/pr-status.sh",
  fingerprint: "f2",
  content: "#!/bin/sh\necho '{}'\n",
};

const SAVED_BEFORE_REFRESH = JSON.stringify({
  v: 10,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [
      {
        ...stepV1("implement"),
        args: null,
        kind: "skill",
        notify: null,
        id: "build",
        session: "new",
        foreach: null,
        variantStep: null,
        route: null,
        outputs: [
          { key: "pr_url", type: "url", required: true, secret: false },
        ],
      },
    ],
    launch: null,
  },
});

const SAVED_BEFORE_CONFIRM = JSON.stringify({
  v: 11,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [
      {
        ...stepV1("implement"),
        args: null,
        kind: "skill",
        notify: null,
        id: "build",
        session: "new",
        foreach: null,
        variantStep: null,
        route: null,
        outputs: null,
      },
    ],
    launch: null,
  },
});

const SAVED_BEFORE_NOTIFY = JSON.stringify({
  v: 12,
  value: {
    name: "ship",
    argument: "add a button",
    argumentSecret: false,
    inputs: [],
    steps: [
      {
        ...stepV1("implement"),
        args: null,
        kind: "skill",
        id: "build",
        session: "new",
        confirm: true,
        foreach: null,
        variantStep: null,
        route: null,
        outputs: null,
      },
      {
        kind: "ask",
        id: "decide",
        question: "Ship it?",
        fields: [],
        transition: "goes-on",
        foreach: null,
        outputs: null,
        route: null,
      },
    ],
    launch: null,
  },
});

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

describe("FlowRunMapper", () => {
  const mapper = new FlowRunMapper(new StepIdDomainService());

  it("names the same run statuses and event types as the columns the database checks", () => {
    expect(RUN_STATUSES).toEqual(STORED_RUN_STATUSES);
    expect(FLOW_EVENT_TYPES).toEqual(STORED_EVENT_TYPES);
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
          new StepAgentDomainService(),
          new SubFlowDomainService(new FlowReferenceDomainService()),
          new FrozenStepDomainService(),
          new WorkflowStepDomainService(
            new StepAgentDomainService(),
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

  it("keeps why a step failed and the commit its variants start from through a save and a read", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_IDS));
    run.steps[0]?.fails("Git could not snapshot the worktree.", LATER);
    run.steps[0]?.startsFrom("c0", LATER);

    const again = mapper.toDomain(mapper.toPersistence(run));

    expect(
      again.steps.map(({ failure, startCommit }) => [failure, startCommit]),
    ).toEqual([["Git could not snapshot the worktree.", "c0"]]);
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
            conflict: { paths: ["src/app.ts"], hunks: 2 },
          },
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["docs/api.md"],
            hunks: 1,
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
    expect(rows.steps[0]?.merge_json).toContain('"v":1');
    expect(again.steps.map(({ merge }) => merge)).toEqual([
      {
        checked: [
          {
            lane: "api",
            outcome: "merged",
            conflict: { paths: ["src/app.ts"], hunks: 2 },
          },
          {
            lane: "docs",
            outcome: "conflict",
            paths: ["docs/api.md"],
            hunks: 1,
            before: "c2",
          },
          { lane: "web", outcome: "left-out", conflict: null },
        ],
        commit: null,
        failure: "markers",
      },
    ]);
  });

  it("reads the variants of a step saved before steps had a workspace as sharing the task's worktree, and keeps an own workspace through a save and a read", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_IDS));
    const rows = mapper.toPersistence(run);
    const json = JSON.parse(rows.run.flow_snapshot) as {
      value: { steps: [{ variantStep: Record<string, unknown> }] };
    };
    json.value.steps[0].variantStep = {
      keep: "artifacts",
      state: [],
      budget: null,
    };
    const before = mapper.toDomain({
      ...rows,
      run: { ...rows.run, flow_snapshot: JSON.stringify(json) },
    });
    json.value.steps[0].variantStep.workspace = "own";
    const own = mapper.toDomain(
      mapper.toPersistence(
        mapper.toDomain({
          ...rows,
          run: { ...rows.run, flow_snapshot: JSON.stringify(json) },
        }),
      ),
    );

    expect(
      [before, own].map(({ snapshot }) =>
        snapshot.steps[0]?.kind === "skill"
          ? snapshot.steps[0].variantStep?.workspace
          : null,
      ),
    ).toEqual(["shared", "own"]);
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

  it("reads the input of a step saved before steps had their own input as no input", () => {
    const stored = storedWith(SAVED_BEFORE_IDS);
    const run = mapper.toDomain({
      ...stored,
      steps: stored.steps.map((step) => ({
        ...step,
        input_json: JSON.stringify({
          v: 1,
          value: { items: ["a"], item: null },
        }),
      })),
    });

    expect(run.stepAt(0)).toMatchObject({ items: ["a"], args: null });
  });

  it("reads a run saved before steps could run a script as it was saved, its skill steps with no MCP server", () => {
    const run = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));

    expect(run.snapshot.steps).toEqual([
      {
        ...stepV1("implement"),
        args: null,
        kind: "skill",
        notify: null,
        confirm: false,
        foreach: null,
        variantStep: null,
        id: "build",
        mcp: [],
        agent: null,
        outputs: null,
        route: null,
        session: "new",
      },
    ]);
  });

  it("reads a run saved before the snapshot kept its launch choices with no launch", () => {
    expect(
      mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS)).snapshot.launch,
    ).toBeNull();
  });

  it("reads a run saved before flows had inputs with no input, and its steps with no output declared", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));

    expect(snapshot.inputs).toEqual([]);
    expect(snapshot.steps.map((step) => step.outputs)).toEqual([null]);
  });

  it("reads a run saved before steps had a next: with no route, and keeps a route through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));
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

    expect(snapshot.steps.map((step) => step.route)).toEqual([null]);
    expect(
      mapper.toDomain(mapper.toPersistence(run)).snapshot.steps[0]?.route,
    ).toEqual(route);
  });

  it("reads a script step saved before steps named their secrets with no secret", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SECRETS));

    expect(
      snapshot.steps.map((step) => step.kind === "script" && step.secrets),
    ).toEqual([[]]);
  });

  it("reads a skill step saved before steps chose their session as one in a new session, and keeps a session through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));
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
      snapshot.steps.map((step) => step.kind === "skill" && step.session),
    ).toEqual(["new"]);
    expect(
      mapper
        .toDomain(mapper.toPersistence(run))
        .snapshot.steps.map((step) => step.kind === "skill" && step.session),
    ).toEqual(["fork"]);
  });

  it("keeps a frozen script and a step without a session through a save and a read", () => {
    const [skill] = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS)).snapshot
      .steps;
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
        launch: { permissionMode: "accept-edits", fastMode: true },
        skills: null,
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

  it("reads a step saved before steps had foreach: with no list, and keeps a foreach step's list and each item run through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));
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

    expect(snapshot.steps.map((step) => step.foreach)).toEqual([null]);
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

  it("reads an output saved before outputs had refresh: and show: as shown with no refresh, and keeps a frozen refresh script through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_REFRESH));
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

    expect(snapshot.steps.map((step) => step.outputs)).toEqual([
      [
        {
          key: "pr_url",
          type: "url",
          required: true,
          secret: false,
          refresh: null,
          show: true,
        },
      ],
    ]);
    expect(again.snapshot).toEqual(run.snapshot);
  });

  it("reads a step saved before steps could wait for approval as one that runs at once, and keeps a question and an approval through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_CONFIRM));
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

    expect(
      snapshot.steps.map(
        (step) =>
          (step.kind === "skill" || step.kind === "script") && step.confirm,
      ),
    ).toEqual([false]);
    expect(again.snapshot).toEqual(run.snapshot);
  });

  it("reads a skill step saved before steps named their agent with no agent, keeping its MCP servers, and keeps an agent through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));
    const linear = {
      kind: "remote" as const,
      name: "linear",
      origin: "project" as const,
      url: "https://mcp.linear.app/mcp",
    };
    const savedV17 = storedWith(
      JSON.stringify({
        v: 17,
        value: {
          ...snapshot,
          steps: snapshot.steps.map((step) => {
            if (step.kind !== "skill") {
              return step;
            }
            const { agent: _agent, ...before } = step;
            return { ...before, mcp: [linear] };
          }),
        },
      }),
    );

    const run = mapper.toDomain(savedV17);
    const codex = storedWith(
      JSON.stringify({
        v: 18,
        value: {
          ...run.snapshot,
          steps: run.snapshot.steps.map((step) =>
            step.kind === "skill" ? { ...step, agent: "codex" } : step,
          ),
        },
      }),
    );
    const again = mapper.toDomain(mapper.toPersistence(mapper.toDomain(codex)));

    expect(
      run.snapshot.steps.map((step) =>
        step.kind === "skill" ? [step.agent, step.mcp.length] : null,
      ),
    ).toEqual([[null, 1]]);
    expect(
      again.snapshot.steps.map((step) =>
        step.kind === "skill" ? step.agent : null,
      ),
    ).toEqual(["codex"]);
  });

  it("reads a run saved before flow: steps as it was saved, and keeps a flow: step, its frozen sub-flow and the run's parent through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));
    const savedV18 = storedWith(JSON.stringify({ v: 18, value: snapshot }));
    const [frozen] = snapshot.steps;
    const final: SnapshotStep = {
      kind: "flow",
      variantStep: null,
      id: "final",
      flow: {
        ref: { level: "personal", repoPath: null, name: "final" },
        source: { kind: "working-tree" },
        inputs: [],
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

    expect(mapper.toDomain(savedV18).snapshot).toEqual(snapshot);
    expect(again.snapshot.steps.at(-1)).toEqual(final);
    expect(again.parent()).toEqual({ runId: "parent-run", seq: 3 });
    expect(mapper.toPersistence(child).run).toMatchObject({
      parent_run_id: "parent-run",
      parent_seq: 3,
    });
    expect(mapper.toDomain(savedV18).parent()).toBeNull();
  });

  it("reads a run saved before the snapshot said its argument was secret as secret when the argument filled a secret first input", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_SCRIPTS));
    const { argumentSecret: _, ...head } = snapshot;
    const token = { name: "token", value: "s3cret", type: "text" as const };
    const savedV19 = (value: object) =>
      mapper.toDomain(storedWith(JSON.stringify({ v: 19, value })));

    expect(
      savedV19({
        ...head,
        argument: "s3cret",
        inputs: [{ ...token, secret: true }],
      }).snapshot.argumentSecret,
    ).toBe(true);
    expect(
      savedV19({
        ...head,
        argument: "s3cret",
        inputs: [{ ...token, secret: false }],
      }).snapshot.argumentSecret,
    ).toBe(false);
    expect(
      savedV19({ ...head, argument: "", inputs: [{ ...token, secret: true }] })
        .snapshot.argumentSecret,
    ).toBe(false);
  });

  it("reads steps saved before a question could be relayed with no notify: script, and keeps a choose: step, its notify: script and who answered through a save and a read", () => {
    const { snapshot } = mapper.toDomain(storedWith(SAVED_BEFORE_NOTIFY));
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
        v: 13,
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

    expect(snapshot.steps.map((step) => step.notify)).toEqual([null, null]);
    expect(run.snapshot.steps[2]).toMatchObject({ kind: "choose", notify });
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

  it("writes one event row per pending event, with its payload", () => {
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

    const [event] = mapper.eventRowsOf(run);

    expect(mapper.eventRowsOf(run)).toHaveLength(1);
    expect(event).toMatchObject({
      run_id: RUN_ID,
      seq: 0,
      type: "step-start",
      created_at: AT,
    });
    expect(JSON.parse(event?.payload_json ?? "null")).toEqual({
      v: 1,
      value: { stepId: "implement", round: 0, sessionId: "session-0" },
    });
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
    const run = new FlowRunMapper(new StepIdDomainService()).toDomain(stored);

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
