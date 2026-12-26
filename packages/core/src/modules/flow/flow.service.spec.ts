import { EventBus, ofType } from "@nestjs/cqrs";
import { LeaveLaneOutCommand } from "@repo/core/modules/flow/commands/leave-lane-out/leave-lane-out.command";
import { NextStepCommand } from "@repo/core/modules/flow/commands/next-step/next-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import {
  FLOW_DB,
  type FlowDb,
} from "@repo/core/modules/flow/database/flow.tables";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowAskOpenedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-opened.event";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import { FlowStepSuspendedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-suspended.event";
import { IN_APP_ANSWERER } from "@repo/core/modules/flow/domain/flow/answerer.types";
import { LANE_GONE } from "@repo/core/modules/flow/domain/flow/lane-failure.catalog";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { ListFlowGroupsQuery } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.query";
import { ListFlowsQuery } from "@repo/core/modules/flow/queries/list-flows/list-flows.query";
import { ListTaskRunsQuery } from "@repo/core/modules/flow/queries/list-task-runs/list-task-runs.query";
import { FlowBudgetService } from "@repo/core/modules/flow/services/flow-budget/flow-budget.service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import { FlowStepAnswerService } from "@repo/core/modules/flow/services/flow-step-answer/flow-step-answer.service";
import { SubFlowService } from "@repo/core/modules/flow/services/sub-flow/sub-flow.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { SessionTokensReachedEvent } from "@repo/core/modules/session/domain/session/session-tokens-reached.event";
import { SessionService } from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { LaneWorktreeReadyEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-ready.event";
import { LaneWorktreeRemovedEvent } from "@repo/core/modules/worktree/domain/lane-worktree/lane-worktree-removed.event";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { FAKE_CLOCK_START } from "@repo/core/test-utils/fake-adapters";
import {
  addFlowSession,
  bootFlows,
  createFlowTask,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
  taskTitles,
} from "@repo/core/test-utils/flow-testing";
import {
  PLUGIN_CLONE,
  pluginServerOf,
} from "@repo/core/test-utils/organisation-plugin-testing";
import { queriesOn } from "@repo/core/test-utils/query-count";
import {
  FAKE_CLAUDE,
  firstSessionOf,
} from "@repo/core/test-utils/task-creation-testing";
import { inMemoryDiskOf } from "@repo/core/test-utils/variant-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASK_ID = "0190a3c2-7b1e-7c00-8000-000000000001";
const NOTIFY_VARIANT_KEYS = [
  "artifacts",
  "dir",
  "kind",
  "label",
  "minutes",
  "rank",
  "score",
  "why",
];
const SESSION_ID = firstSessionOf(TASK_ID).id;
const ADDED_ID = "0190a3c2-7b1e-7c00-9000-0000000000a2";
const DONE_REPLY = "The research is in research.md.\n\n<verdikt-step-done/>";

const SHIP = `description: Research, implement, then review
steps:
  - skill: research
    model: haiku
    then: goes-on
  - skill: implement
    model: sonnet
    effort: max
    then: goes-on
  - skill: review
`;

const STEPS_WITH_ARGS = `steps:
  - skill: rpi
    args: "create-research-questions. $ARGUMENTS"
    then: goes-on
  - skill: rpi
    args: create-research
  - skill: review
`;

const GOES_ON_TOGETHER = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    session: reuse
    then: goes-on
  - skill: review
    session: fork
`;

const EACH = `steps:
  - skill: implement
    foreach: |
      alpha
      beta
    args: "\${{ item }}"
    then: goes-on
  - skill: review
`;

const OVERRIDDEN = `steps:
  - skill: implement
    foreach: |
      [{"label": "careful"}, {"label": "terse", "skill": "review", "model": "haiku"}, {"label": "deep", "skill": "deploy"}]
    then: goes-on
  - skill: review
`;

const PICKED = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    id: build
    foreach: |
      claude
      codex
    args: "\${{ item }}"
    then: goes-on
  - choose: \${{ steps.build.outputs }}
    id: pick
    ask: Which one goes on?
    notify: ./scripts/notify.sh
  - skill: review
`;

const TRIED = `steps:
  - skill: research
    then: goes-on
  - run: ./scripts/try.sh
    id: try
    foreach: |
      careful
      terse
      quick
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
  - run: ./scripts/try.sh
    id: check
`;

const LANES = `steps:
  - skill: research
    then: goes-on
  - run: ./scripts/try.sh
    id: try
    workspace: own
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
    merge: winner
  - run: ./scripts/try.sh
    id: check
`;

const PARTS = `steps:
  - skill: research
    then: goes-on
  - run: ./scripts/try.sh
    id: parts
    workspace: own
    foreach: |
      api
      web
  - merge: all
  - run: ./scripts/try.sh
    id: check
`;

const PARTS_RESOLVED = PARTS.replace(
  "  - merge: all\n",
  "  - merge: all\n    resolve:\n      model: opus\n      effort: high\n",
);

const SKILL_LANES = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    id: draft
    workspace: own
    foreach: |
      careful
      terse
    then: goes-on
  - choose: \${{ steps.draft.outputs }}
    id: pick
    ask: Which one goes on?
    merge: winner
  - skill: review
`;

const TRIED_FIRST = `steps:
  - run: ./scripts/try.sh
    id: try
    foreach: |
      careful
      terse
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
`;

const BUDGETED = `steps:
  - skill: research
    then: goes-on
  - run: ./scripts/try.sh
    id: try
    budget:
      minutes: 30
    foreach: |
      [{"label": "careful"}, {"label": "terse", "budget": {"minutes": 5}}, {"label": "quick"}]
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which one goes on?
`;

const TOKENED = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    id: build
    budget:
      tokens: 400000
    foreach: |
      [{"label": "claude"}, {"label": "codex", "budget": {"minutes": 10}}]
    then: goes-on
  - choose: \${{ steps.build.outputs }}
    id: pick
    ask: Which one goes on?
`;

const TRY = "#!/bin/sh\nexit 0\n";

const RELAYED = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    confirm: true
    notify: ./scripts/notify.sh
`;

const NOTIFY = "#!/bin/sh\ncat\n";

const PAIR = `steps:
  - skill: research
  - skill: implement
`;

const GATED = `steps:
  - skill: research
    then: goes-on
  - skill: implement
    confirm: true
`;

function offeredAs({
  token,
  launchable,
  problem,
}: {
  token: string;
  launchable: boolean;
  problem: string | null;
}) {
  return { token, launchable, problem };
}

function doneAt(stepIndex: number, sessionId = SESSION_ID) {
  return {
    sessionId,
    lastAssistantMessage: DONE_REPLY,
    stepIndex,
  };
}

describe("FlowService", () => {
  let bed: FlowBed;
  let sessions: SessionService;
  let hookToken: string;

  beforeEach(async () => {
    await bootWith();
  });

  async function bootWith(
    options: Parameters<typeof bootFlows>[0] = {},
  ): Promise<void> {
    bed = await bootFlows(options);
    sessions = bed.module.get(SessionService);
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
      { folder: "implement", text: "" },
      { folder: "review", text: "" },
      { folder: "rpi", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "pair", text: PAIR },
      { name: "steps-with-args", text: STEPS_WITH_ARGS },
      { name: "together", text: GOES_ON_TOGETHER },
      { name: "each", text: EACH },
      { name: "overridden", text: OVERRIDDEN },
      { name: "gated", text: GATED },
      { name: "picked", text: PICKED },
      { name: "relayed", text: RELAYED },
      { name: "tried", text: TRIED },
      { name: "lanes", text: LANES },
      { name: "skill-lanes", text: SKILL_LANES },
      { name: "parts", text: PARTS },
      { name: "parts-resolved", text: PARTS_RESOLVED },
      { name: "tried-first", text: TRIED_FIRST },
      { name: "budgeted", text: BUDGETED },
      { name: "tokened", text: TOKENED },
    ]);
  }

  afterEach(async () => {
    await bed.module.close();
  });

  async function createTask(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  async function launch(prompt: string): Promise<void> {
    await createTask(prompt);
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    await started();
  }

  async function started(sessionId = SESSION_ID): Promise<string[]> {
    let args: string[] = [];
    await sessions.start({ sessionId }, (start) => {
      hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
      args = start.args;
      return Promise.resolve(null);
    });
    return args;
  }

  function runOf(sessionId = SESSION_ID) {
    return bed.queries.execute(new GetFlowRunQuery({ sessionId }));
  }

  async function nextSessionOf(sessionId = SESSION_ID): Promise<string> {
    const target = (await runOf(sessionId))?.next ?? null;
    const nextId = target?.kind === "session" ? target.sessionId : null;
    if (nextId === null) {
      throw new Error(`the step of ${sessionId} has no next session`);
    }
    return nextId;
  }

  async function sessionsOfTask() {
    return (await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? [];
  }

  function replyEnds(lastAssistantMessage: string): void {
    bed.receiver.deliver({
      token: hookToken,
      event: "Stop",
      body: { last_assistant_message: lastAssistantMessage },
    });
  }

  function promptSubmitted(): void {
    bed.receiver.deliver({
      token: hookToken,
      event: "UserPromptSubmit",
      body: { prompt: "Go on." },
    });
  }

  async function firstChanges(count: number) {
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchRuns({ signal: stop.signal });
    const seen = [];
    while (seen.length < count) {
      seen.push((await changes.next()).value);
    }
    stop.abort();
    await changes.return(undefined);
    return seen;
  }

  async function handedOver(): Promise<string> {
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({
        next: { kind: "session", sessionId: expect.any(String) },
      });
    });
    return nextSessionOf();
  }

  function next(fromStep: number, sessionId = SESSION_ID) {
    return bed.commands.execute(new NextStepCommand({ sessionId, fromStep }));
  }

  it("lists the flows of a repo with their steps, and sees the one that calls a skill the repo does not have", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      { name: "broken", text: "steps:\n  - skill: deploy\n" },
    ]);

    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );

    expect(
      flows.map(({ token, stepCount, launchable, problem }) => ({
        token,
        stepCount,
        launchable,
        problem,
      })),
    ).toEqual([
      {
        token: "/broken",
        stepCount: 1,
        launchable: false,
        problem:
          "Line 2: step 1 calls /deploy, a skill this repo does not have.",
      },
      { token: "/ship", stepCount: 3, launchable: true, problem: null },
    ]);
  });

  it("tells what each listed flow asks for before it starts", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
      {
        name: "bump",
        text: "version: 2\ninputs:\n  part:\n    type: text\nsteps:\n  - run: ./check.sh\n",
      },
      { name: "check", text: "version: 2\nsteps:\n  - run: ./check.sh\n" },
    ]);

    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );

    expect(
      flows.map(({ token, launchAsk, inputs }) => ({
        token,
        launchAsk,
        inputs: inputs.map(({ name }) => name),
      })),
    ).toEqual([
      { token: "/bump", launchAsk: "inputs", inputs: ["part"] },
      { token: "/check", launchAsk: "nothing", inputs: [] },
      { token: "/ship", launchAsk: "text", inputs: [] },
    ]);
  });

  it("creates a task from a flow token: records the run, names the task after the argument, and starts the first step, titled by its skill, with its own model", async () => {
    await createTask("/ship add a button");

    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toEqual({
        runId: expect.any(String),
        status: "running",
        flowName: "ship",
        source: { kind: "working-tree" },
        steps: [
          {
            kind: "skill",
            id: "research",
            skill: "research",
            version: {
              skill: "research",
              level: "project",
              digest: expect.any(String),
            },
            args: null,
            prompt: "/research add a button",
            transition: "goes-on",
            status: "running",
            round: 0,
          },
          {
            kind: "skill",
            id: "implement",
            skill: "implement",
            version: {
              skill: "implement",
              level: "project",
              digest: expect.any(String),
            },
            args: null,
            prompt: "/implement add a button",
            transition: "goes-on",
            status: null,
            round: 0,
          },
          {
            kind: "skill",
            id: "review",
            skill: "review",
            version: {
              skill: "review",
              level: "project",
              digest: expect.any(String),
            },
            args: null,
            prompt: "/review add a button",
            transition: "waits",
            status: null,
            round: 0,
          },
        ],
        seq: 0,
        stepIndex: 0,
        round: 0,
        stop: null,
        paused: false,
        conflict: null,
        suspension: null,
        answer: null,
        done: false,
        upcoming: 1,
        next: null,
        missing: [],
        parent: null,
        continues: false,
        skipTo: [],
        reruns: [],
      });
    });
    await expect(taskTitles(bed)).resolves.toEqual(["add a button"]);
    const [listed] = await sessionsOfTask();
    expect(listed?.title).toBe("/research add a button");
    const first = await started();
    expect(first.slice(2, 4)).toEqual(["--model", "haiku"]);
    expect(first.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:research add a button",
    ]);
    expect(first.join(" ")).toContain("<verdikt-step-done/>");
  });

  it("starts the next step in a new session of the same task, with a fresh conversation, its own model and effort, once the reply of a goes-on step ends with the marker", async () => {
    await launch("/ship add a button");

    replyEnds(DONE_REPLY);

    const nextId = await handedOver();
    expect(nextId).not.toBe(SESSION_ID);
    const listed = await sessionsOfTask();
    expect(listed.map(({ id, state }) => ({ id, state }))).toEqual(
      expect.arrayContaining([
        { id: SESSION_ID, state: "off" },
        { id: nextId, state: "on" },
      ]),
    );
    expect(listed).toHaveLength(2);
    await expect(runOf(nextId)).resolves.toMatchObject({
      stepIndex: 1,
      done: false,
      next: null,
    });
    await expect(runOf()).resolves.toMatchObject({ stepIndex: 0 });
    const step = await started(nextId);
    expect(step[0]).toBe("--session-id");
    expect(step).not.toContain("--resume");
    expect(step.slice(2, 6)).toEqual(["--model", "sonnet", "--effort", "max"]);
    expect(step.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:implement add a button",
    ]);
  });

  it("starts a step that reuses in a new session going on with the conversation of the step before, and a step that forks in a copy of it", async () => {
    await createTask("/together add a button");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const [, conversation] = await started();

    replyEnds(DONE_REPLY);
    const reusing = await handedOver();
    const reused = await started(reusing);

    expect(reusing).not.toBe(SESSION_ID);
    expect(reused.slice(0, 2)).toEqual(["--resume", conversation]);
    expect(reused).not.toContain("--session-id");

    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      await expect(runOf(reusing)).resolves.toMatchObject({
        next: { kind: "session", sessionId: expect.any(String) },
      });
    });
    const forked = await started(await nextSessionOf(reusing));

    expect(forked.slice(0, 5)).toEqual([
      "--resume",
      conversation,
      "--fork-session",
      "--session-id",
      expect.not.stringMatching(conversation ?? ""),
    ]);
  });

  it("lists the run of a task as its node: its flow, the place of its current step among all its steps, and each step run played with what opens it", async () => {
    await launch("/ship add a button");
    replyEnds(DONE_REPLY);
    const second = await handedOver();

    const { runs } = await bed.queries.execute(
      new ListTaskRunsQuery({ taskIds: [TASK_ID, ADDED_ID] }),
    );

    const runId = (await runOf())?.runId;
    expect(runs).toEqual([
      {
        taskId: TASK_ID,
        runId,
        flowName: "ship",
        number: 1,
        keptFrom: null,
        numbered: false,
        level: "project",
        status: "running",
        stop: null,
        paused: false,
        currentSeq: 1,
        stepIndex: 1,
        stepCount: 3,
        steps: [
          {
            seq: 0,
            stepId: "research",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            kept: false,
            status: "success",
            target: { kind: "session", sessionId: SESSION_ID },
            item: null,
            variants: null,
            keepFailure: null,
            lane: null,
            workspace: "shared",
            merge: null,
            join: null,
            resolving: null,
            agent: "claude",
            workflow: null,
            sub: null,
          },
          {
            seq: 1,
            stepId: "implement",
            round: 0,
            looped: false,
            earlierSessionIds: [],
            kept: false,
            status: "running",
            target: { kind: "session", sessionId: second },
            item: null,
            variants: null,
            keepFailure: null,
            lane: null,
            workspace: "shared",
            merge: null,
            join: null,
            resolving: null,
            agent: "claude",
            workflow: null,
            sub: null,
          },
        ],
        outputs: [],
        agent: "claude",
      },
    ]);
  });

  it("plays each item of a foreach: step in its own session, one after the other, and lists each item run with its place and label", async () => {
    await createTask("/each add a button");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const firstArgs = await started();
    expect(firstArgs.join(" ")).toContain("alpha");

    replyEnds(DONE_REPLY);
    const second = await handedOver();
    const secondArgs = await started(second);
    expect(secondArgs.join(" ")).toContain("beta");
    expect(secondArgs.join(" ")).not.toContain("alpha");

    const { runs } = await bed.queries.execute(
      new ListTaskRunsQuery({ taskIds: [TASK_ID] }),
    );
    expect(runs[0]?.steps).toEqual([
      {
        seq: 1,
        stepId: "implement",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "success",
        target: { kind: "session", sessionId: SESSION_ID },
        item: { index: 0, count: 2, label: "alpha" },
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        agent: "claude",
        workflow: null,
        sub: null,
      },
      {
        seq: 2,
        stepId: "implement",
        round: 0,
        looped: false,
        earlierSessionIds: [],
        kept: false,
        status: "running",
        target: { kind: "session", sessionId: second },
        item: { index: 1, count: 2, label: "beta" },
        variants: null,
        keepFailure: null,
        lane: null,
        workspace: "shared",
        merge: null,
        join: null,
        resolving: null,
        agent: "claude",
        workflow: null,
        sub: null,
      },
    ]);
    expect(runs[0]).toMatchObject({ currentSeq: 2, stepIndex: 0 });
  });

  it("starts each item with the skill and model its object overrides, and fails the item that calls a skill the repo does not have", async () => {
    await createTask("/overridden");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const careful = (await started()).join(" ");
    expect(careful).toContain("/verdikt-flow:implement");
    expect(careful).toContain("opus");

    replyEnds(DONE_REPLY);
    const terseId = await handedOver();
    const terse = (await started(terseId)).join(" ");
    expect(terse).toContain("/verdikt-flow:review");
    expect(terse).toContain("haiku");
    expect(terse).not.toContain("/verdikt-flow:implement");

    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      const { runs } = await bed.queries.execute(
        new ListTaskRunsQuery({ taskIds: [TASK_ID] }),
      );
      expect(runs[0]?.steps.at(-1)).toMatchObject({
        seq: 3,
        status: "failed",
        target: { kind: "step" },
        item: { index: 2, count: 3, label: "deep" },
      });
    });
    expect(await sessionsOfTask()).toHaveLength(2);
  });

  it("goes on through every step, each in its own session, until the last one waits", async () => {
    await launch("/ship add a button");

    replyEnds(DONE_REPLY);
    const second = await handedOver();
    await started(second);
    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      await expect(runOf(second)).resolves.toMatchObject({
        next: { kind: "session", sessionId: expect.any(String) },
      });
    });
    const third = await nextSessionOf(second);

    expect(new Set([SESSION_ID, second, third]).size).toBe(3);
    await expect(runOf(third)).resolves.toMatchObject({
      stepIndex: 2,
      done: true,
    });
    const last = await started(third);
    expect(last[0]).toBe("--session-id");
    expect(last.slice(-2)).toEqual(["--", "/verdikt-flow:review add a button"]);
    await expect(sessionsOfTask()).resolves.toHaveLength(3);
  });

  it("records the run, each of its steps and their events as it goes, and ends it in success once the last step's reply ends", async () => {
    await launch("/ship add a button");
    bed.clock.advance(1000);
    replyEnds(DONE_REPLY);
    const second = await handedOver();
    await started(second);
    bed.clock.advance(1000);
    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      await expect(runOf(second)).resolves.toMatchObject({
        next: { kind: "session", sessionId: expect.any(String) },
      });
    });
    const third = await nextSessionOf(second);
    await started(third);

    bed.clock.advance(1000);
    replyEnds("The review is done.");

    const db = bed.module.get<symbol, FlowDb>(FLOW_DB);
    await vi.waitFor(async () => {
      await expect(
        db.selectFrom("flow_run").select("status").executeTakeFirst(),
      ).resolves.toEqual({ status: "success" });
    });
    const run = await db
      .selectFrom("flow_run")
      .select(["id", "task_id", "flow_source", "ended_at"])
      .executeTakeFirstOrThrow();
    expect(run.task_id).toBe(TASK_ID);
    expect(run.ended_at).not.toBeNull();
    await expect(
      db
        .selectFrom("flow_run_step")
        .select(["seq", "step_id", "session_id", "status"])
        .where("run_id", "=", run.id)
        .orderBy("seq")
        .execute(),
    ).resolves.toEqual([
      {
        seq: 0,
        step_id: "research",
        session_id: SESSION_ID,
        status: "success",
      },
      { seq: 1, step_id: "implement", session_id: second, status: "success" },
      { seq: 2, step_id: "review", session_id: third, status: "success" },
    ]);
  });

  it("keeps running the flow it launched when its file changes during the run", async () => {
    await launch("/ship add a button");
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: `steps:
  - skill: review
  - skill: research
`,
      },
    ]);

    await expect(runOf()).resolves.toMatchObject({
      flowName: "ship",
      steps: [
        { skill: "research" },
        { skill: "implement" },
        { skill: "review" },
      ],
    });
    await next(0);
    const step = await started(await nextSessionOf());
    expect(step.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:implement add a button",
    ]);
  });

  it("starts each step with its own args, the flow's text only where $ARGUMENTS stands or where a step has no args", async () => {
    await createTask("/steps-with-args TECH-1234 add X");

    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({
        steps: [
          {
            skill: "rpi",
            args: "create-research-questions. $ARGUMENTS",
            prompt: "/rpi create-research-questions. TECH-1234 add X",
          },
          {
            skill: "rpi",
            args: "create-research",
            prompt: "/rpi create-research",
          },
          { skill: "review", args: null, prompt: "/review TECH-1234 add X" },
        ],
      });
    });
    const first = await started();
    expect(first.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:rpi create-research-questions. TECH-1234 add X",
    ]);
    replyEnds(DONE_REPLY);
    const second = await handedOver();
    const step = await started(second);
    expect(step.slice(-2)).toEqual(["--", "/verdikt-flow:rpi create-research"]);
  });

  it("stays on a goes-on step whose reply ends without the marker", async () => {
    await launch("/ship add a button");
    const run = vi.spyOn(bed.module.get(FlowService), "replyEnded");

    replyEnds("I have a question before I go on.");

    await vi.waitFor(() => {
      expect(run).toHaveBeenCalled();
    });
    await expect(runOf()).resolves.toMatchObject({
      stepIndex: 0,
      next: null,
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(1);
  });

  it("starts the next step only once when the same marker comes twice", async () => {
    await launch("/ship add a button");
    const steps = vi.spyOn(sessions, "startStep");

    replyEnds(DONE_REPLY);
    replyEnds(DONE_REPLY);

    await handedOver();
    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(1);
    });
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
    expect(steps).toHaveBeenCalledTimes(1);
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("tells a step session moved on once its reply hands over, and not while its step waits for you", async () => {
    const flows = bed.module.get(FlowService);
    await expect(flows.movedOnFrom(SESSION_ID)).resolves.toBe(false);
    await launch("/ship add a button");

    await expect(flows.movedOnFrom(SESSION_ID)).resolves.toBe(false);
    await flows.replyEnded(doneAt(0));

    await expect(flows.movedOnFrom(SESSION_ID)).resolves.toBe(true);
    const nextId = await nextSessionOf();
    await expect(flows.movedOnFrom(nextId)).resolves.toBe(false);
    await flows.replyEnded({ ...doneAt(1, nextId), lastAssistantMessage: "" });
    await expect(flows.movedOnFrom(nextId)).resolves.toBe(false);
  });

  it("tells the end of a run once, and no step that hands over to the next", async () => {
    const ends: unknown[] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowRunEndedEvent, FlowStepFailedEvent))
      .subscribe((event) => ends.push(event.props));
    const flows = bed.module.get(FlowService);
    await launch("/ship add a button");
    const runId = (await runOf())?.runId ?? "";

    await flows.replyEnded(doneAt(0));
    const second = await nextSessionOf();
    await flows.replyEnded(doneAt(1, second));
    const third = await nextSessionOf(second);
    expect(ends).toEqual([]);
    await flows.replyEnded(doneAt(2, third));

    expect(ends).toEqual([
      {
        runId,
        taskId: TASK_ID,
        seq: 2,
        flow: "ship",
        status: "success",
        at: expect.any(Date),
      },
    ]);
    await expect(flows.movedOnFrom(third)).resolves.toBe(true);
  });

  it("waits on a step that waits for you, whatever its reply says, until you start the next step", async () => {
    await launch("/pair add a button");

    replyEnds(DONE_REPLY);
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
    await expect(runOf()).resolves.toMatchObject({
      stepIndex: 0,
      next: null,
    });

    const view = await next(0);
    expect(view).toMatchObject({
      stepIndex: 0,
      next: { kind: "session", sessionId: expect.any(String) },
    });
    const nextId = await nextSessionOf();
    await expect(runOf(nextId)).resolves.toMatchObject({
      stepIndex: 1,
      done: true,
    });
    const step = await started(nextId);
    expect(step.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:implement add a button",
    ]);
  });

  it("is done on its last step, where starting the next step changes nothing", async () => {
    await launch("/pair add a button");
    await next(0);
    const last = await nextSessionOf();
    await started(last);

    await expect(next(1, last)).resolves.toMatchObject({
      stepIndex: 1,
      done: true,
      next: null,
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("starts the next step only once when Next is clicked twice from the same step", async () => {
    await launch("/ship add a button");
    const steps = vi.spyOn(sessions, "startStep");

    const [first, second] = await Promise.all([next(0), next(0)]);

    expect(first.next).not.toBeNull();
    expect(second.next).toEqual(first.next);
    expect(steps).toHaveBeenCalledTimes(1);
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("does not skip a step when Next comes from the step the marker already ended", async () => {
    await launch("/ship add a button");
    replyEnds(DONE_REPLY);
    const nextId = await handedOver();
    const steps = vi.spyOn(sessions, "startStep");

    await expect(next(0)).resolves.toMatchObject({
      stepIndex: 0,
      next: { kind: "session", sessionId: nextId },
    });
    expect(steps).not.toHaveBeenCalled();
    await expect(runOf(nextId)).resolves.toMatchObject({ stepIndex: 1 });
  });

  it("does not let a late marker of the step Next already ended advance the run again", async () => {
    await launch("/ship add a button");
    await next(0);
    const steps = vi.spyOn(sessions, "startStep");
    const run = vi.spyOn(bed.module.get(FlowService), "replyEnded");

    replyEnds(DONE_REPLY);

    await vi.waitFor(() => {
      expect(run).toHaveBeenCalled();
    });
    await expect(run.mock.results[0]?.value).resolves.toBe(false);
    expect(steps).not.toHaveBeenCalled();
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("tells of each step it starts, at launch and at each hand-over, but not of a step that could not start", async () => {
    const stepStarts: FlowStepStartedEvent["props"][] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowStepStartedEvent))
      .subscribe((event) => stepStarts.push(event.props));
    await launch("/ship add a button");
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    const runId = run?.id ?? "";
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );
    await next(0);
    expect(stepStarts).toHaveLength(1);
    bed.clock.advance(1000);
    await bed.module.get(FlowService).rerunStep({ runId, seq: 1 });

    expect(stepStarts).toEqual([
      {
        runId,
        taskId: TASK_ID,
        seq: 0,
        flow: "ship",
        level: "project",
        step: 0,
        steps: 3,
        at: run?.startedAt,
      },
      {
        runId,
        taskId: TASK_ID,
        seq: 1,
        flow: "ship",
        level: "project",
        step: 1,
        steps: 3,
        at: new Date((run?.startedAt.getTime() ?? 0) + 1000),
      },
    ]);
  });

  it("suspends on a step that waits for approval, opening no session and telling it waits, then opens its session once approved", async () => {
    const suspensions: FlowStepSuspendedEvent["props"][] = [];
    const stepStarts: FlowStepStartedEvent["props"][] = [];
    const bus = bed.module.get(EventBus);
    bus
      .pipe(ofType(FlowStepSuspendedEvent))
      .subscribe((event) => suspensions.push(event.props));
    bus
      .pipe(ofType(FlowStepStartedEvent))
      .subscribe((event) => stepStarts.push(event.props));
    await launch("/gated add a button");
    const runId =
      (
        await bed.module
          .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
          .bySessionId(SESSION_ID)
      )?.id ?? "";

    await next(0);

    expect(suspensions).toEqual([
      {
        runId,
        taskId: TASK_ID,
        seq: 1,
        flow: "gated",
        waitsFor: "approval",
        text: "/implement add a button",
      },
    ]);
    await expect(sessionsOfTask()).resolves.toHaveLength(1);
    const service = bed.module.get(FlowStepAnswerService);
    await expect(
      service.answered({
        runId,
        seq: 1,
        answer: "ok",
        fields: {},
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toBe(false);

    const target = await service.approved({
      runId,
      seq: 1,
      answerer: IN_APP_ANSWERER,
    });

    expect(target).toEqual({ kind: "session", sessionId: expect.any(String) });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
    await expect(
      service.approved({
        runId,
        seq: 1,
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toBeNull();
    expect(stepStarts.map(({ step }) => step)).toEqual([0, 1]);
  });

  it("gives each skill variant its run, its step, its label and the folder for its artifacts", async () => {
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/notify.sh": NOTIFY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/notify.sh",
      content: NOTIFY,
      fingerprint: trust.fingerprintOf(NOTIFY),
    });
    await launch("/picked add a button");
    const worktree =
      (await bed.module.get(WorktreeService).placeOf(TASK_ID))?.path ?? "";
    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({
        next: { kind: "step" },
      });
    });
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    let env: Record<string, string> = {};
    await vi.waitFor(async () => {
      const sessionId =
        (
          await bed.module
            .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
            .bySessionId(SESSION_ID)
        )?.stepAt(2)?.sessionId ?? null;
      expect(sessionId).not.toBeNull();
      await sessions.start({ sessionId: sessionId ?? "" }, (start) => {
        env = start.env;
        return Promise.resolve(null);
      });
    });

    expect(run?.key).toBe("r1");
    expect(env).toMatchObject({
      VERDIKT_RUN: "r1",
      VERDIKT_STEP: "build",
      VERDIKT_VARIANT: "claude",
      VERDIKT_ARTIFACTS_DIR: `${worktree}/.verdikt/runs/r1/build/claude`,
    });
    await expect(
      inMemoryDiskOf(bed).exists(`${worktree}/.verdikt/runs/r1/build/claude`),
    ).resolves.toBe(true);
  });

  it("plays three run: variants from the same start, and the step after the choice sees only the kept one", async () => {
    const scripts: FlowScriptStepStartedEvent["props"][] = [];
    const seen: string[][] = [];
    const worktrees = bed.module.get(WorktreeService);
    const flows = bed.module.get(FlowService);
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    await launch("/tried add a button");
    const worktree = (await worktrees.placeOf(TASK_ID))?.path ?? "";
    const files = bed.git.filesOf(worktree);
    files.set("app.ts", "start\n");
    replyEnds(DONE_REPLY);

    for (const [index, label] of ["careful", "terse", "quick"].entries()) {
      await vi.waitFor(() => {
        expect(scripts).toHaveLength(index + 1);
      });
      const script = scripts[index];
      if (script === undefined) throw new Error("no variant started");
      seen.push([...files.keys()].toSorted());
      files.set(`${label}.ts`, `${label}\n`);
      await flows.scriptStepEnded({
        runId: script.runId,
        seq: script.seq,
        status: "success",
        outputs: {},
      });
    }
    const runId = scripts[0]?.runId ?? "";
    await vi.waitFor(async () => {
      const run = await bed.module
        .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
        .getById(runId);
      expect(run?.stepAt(5)?.status).toBe("suspended");
    });
    expect([...files.keys()].toSorted()).toEqual(["app.ts"]);
    await expect(
      flows.relayAnswer({
        runId,
        seq: 5,
        choice: "terse",
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toBe("answered");
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(4);
    });

    expect(seen).toEqual([["app.ts"], ["app.ts"], ["app.ts"]]);
    expect(scripts[3]?.seq).toBe(6);
    expect([...files.keys()].toSorted()).toEqual(["app.ts", "terse.ts"]);
  });

  it("leaves no lane worktree when the run is stopped while git makes them", async () => {
    const worktrees = bed.module.get(WorktreeService);
    const flows = bed.module.get(FlowService);
    const gitAdds = Promise.withResolvers<null>();
    const add = bed.git.addDetachedWorktree.bind(bed.git);
    const adding = vi
      .spyOn(bed.git, "addDetachedWorktree")
      .mockImplementation(async (input) => {
        await gitAdds.promise;
        return add(input);
      });
    const ready = vi.spyOn(flows, "variantsReady");
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    await launch("/lanes add a button");
    replyEnds(DONE_REPLY);
    await vi.waitFor(() => {
      expect(adding).toHaveBeenCalledTimes(2);
    });
    const [playing] = await flows.taskRuns([TASK_ID]);

    await bed.module.get(FlowRunControlService).stop(playing?.runId ?? "");
    gitAdds.resolve(null);

    await vi.waitFor(async () => {
      expect(ready).toHaveBeenCalledTimes(1);
      expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    });
  });

  it("plays two own run: variants at once, each in a lane worktree of its own, and keeps only the winner's file once the lanes are gone", async () => {
    const scripts: FlowScriptStepStartedEvent["props"][] = [];
    const worktrees = bed.module.get(WorktreeService);
    const flows = bed.module.get(FlowService);
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    await launch("/lanes add a button");
    const worktree = (await worktrees.placeOf(TASK_ID))?.path ?? "";
    const files = bed.git.filesOf(worktree);
    files.set("app.ts", "start\n");
    replyEnds(DONE_REPLY);

    await vi.waitFor(() => {
      expect(scripts).toHaveLength(2);
    });
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    expect(lanes.map((lane) => lane.seq)).toEqual(
      scripts.map((script) => script.seq),
    );
    for (const [index, label] of ["careful", "terse"].entries()) {
      const lane = lanes[index];
      if (lane === undefined) throw new Error("no lane worktree");
      bed.git.filesOf(lane.path).set(`${label}.ts`, `${label}\n`);
    }
    const range = await bed.module
      .get(PortService)
      .claimLane(lanes[0]?.laneId ?? "");
    const [playing] = await flows.taskRuns([TASK_ID]);
    const tried = playing?.steps.find((step) => step.stepId === "try");
    expect(tried?.variants?.map((variant) => variant.worktree)).toEqual(
      lanes.map((one) => one.name),
    );
    expect(
      playing?.steps
        .filter((step) => step.item !== null)
        .map(({ lane, workspace }) => ({ lane, workspace })),
    ).toEqual([
      {
        lane: { worktree: lanes[0]?.name, port: range.base },
        workspace: "own",
      },
      { lane: { worktree: lanes[1]?.name, port: null }, workspace: "own" },
    ]);
    expect(playing?.steps[0]).toMatchObject({
      workspace: "shared",
      lane: null,
    });
    await expect(
      queriesOn("port_range", () => flows.taskRuns([TASK_ID])),
    ).resolves.toHaveLength(1);
    for (const script of scripts) {
      await flows.scriptStepEnded({
        runId: script.runId,
        seq: script.seq,
        status: "success",
        outputs: {},
      });
    }
    const runId = scripts[0]?.runId ?? "";
    await vi.waitFor(async () => {
      const run = await bed.module
        .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
        .getById(runId);
      expect(run?.stepAt(4)?.status).toBe("suspended");
    });
    expect([...files.keys()].toSorted()).toEqual(["app.ts"]);
    await expect(
      flows.relayAnswer({
        runId,
        seq: 4,
        choice: "terse",
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toBe("answered");
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(3);
    });

    expect(scripts[2]?.seq).toBe(5);
    expect([...files.keys()].toSorted()).toEqual(["app.ts", "terse.ts"]);
    await expect(worktrees.lanesOfTask(TASK_ID)).resolves.toEqual([]);
    expect(
      bed.git.worktreesOf(FLOW_BED_ROOT).map((one) => one.path),
    ).not.toEqual(expect.arrayContaining(lanes.map((lane) => lane.path)));
  });

  it("merges every part of an own run: step into the task's worktree at a merge: all step, then plays the next step on both parts' files with no lane left", async () => {
    const scripts: FlowScriptStepStartedEvent["props"][] = [];
    const worktrees = bed.module.get(WorktreeService);
    const flows = bed.module.get(FlowService);
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    await launch("/parts add a button");
    const worktree = (await worktrees.placeOf(TASK_ID))?.path ?? "";
    const files = bed.git.filesOf(worktree);
    files.set("app.ts", "start\n");
    replyEnds(DONE_REPLY);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(2);
    });
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    for (const [index, part] of ["api", "web"].entries()) {
      bed.git.filesOf(lanes[index]?.path ?? "").set(`${part}.ts`, `${part}\n`);
    }
    const head = bed.git.headOf(worktree);

    for (const script of scripts) {
      await flows.scriptStepEnded({
        runId: script.runId,
        seq: script.seq,
        status: "success",
        outputs: {},
      });
    }
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(3);
    });

    expect(scripts[2]?.stepId).toBe("check");
    expect([...files.keys()].toSorted()).toEqual([
      "api.ts",
      "app.ts",
      "web.ts",
    ]);
    expect(bed.git.headOf(worktree)).toBe(head);
    await expect(worktrees.lanesOfTask(TASK_ID)).resolves.toEqual([]);
    const [playing] = await flows.taskRuns([TASK_ID]);
    expect(
      playing?.steps.find((step) => step.merge !== null)?.merge,
    ).toStrictEqual({
      phase: "done",
      lanes: [
        { lane: "api", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
        { lane: "web", outcome: "merged", paths: [], hunks: 0, unmarked: [] },
      ],
      next: { id: "check", does: "check" },
      failure: null,
      resolve: { model: "sonnet", effort: "medium", always: false },
      agent: null,
    });
  });

  async function conflictingParts(prompt = "/parts add a button") {
    const scripts: FlowScriptStepStartedEvent["props"][] = [];
    const worktrees = bed.module.get(WorktreeService);
    const flows = bed.module.get(FlowService);
    const steps = vi.spyOn(sessions, "startStep");
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    await launch(prompt);
    const worktree = (await worktrees.placeOf(TASK_ID))?.path ?? "";
    const files = bed.git.filesOf(worktree);
    files.set("app.ts", "start\n");
    replyEnds(DONE_REPLY);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(2);
    });
    const lanes = await worktrees.lanesOfTask(TASK_ID);
    for (const [index, part] of ["api", "web"].entries()) {
      bed.git.filesOf(lanes[index]?.path ?? "").set("app.ts", `${part}\n`);
    }
    steps.mockClear();
    for (const script of scripts) {
      await flows.scriptStepEnded({
        runId: script.runId,
        seq: script.seq,
        status: "success",
        outputs: {},
      });
    }
    await vi.waitFor(() => {
      expect(steps).toHaveBeenCalledTimes(1);
    });
    const [from, resolving] = steps.mock.calls[0] ?? [];
    await started(resolving?.sessionId);
    return { scripts, files, from, resolving, worktrees, flows };
  }

  it("lets an agent resolve two parts that change the same line, in a new session with the model and effort of resolve:, then merges the part and plays the next step", async () => {
    const { scripts, files, from, resolving, worktrees } =
      await conflictingParts();

    expect(from).toBe(SESSION_ID);
    expect(resolving?.step).toMatchObject({
      model: "sonnet",
      effort: "medium",
      conversation: { kind: "new" },
    });
    expect(resolving?.step.prompt).toContain("- app.ts");
    expect(files.get("app.ts")).toContain("<<<<<<<");
    files.set("app.ts", "api\nweb\n");
    replyEnds(DONE_REPLY);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(3);
    });

    expect(scripts[2]?.stepId).toBe("check");
    expect(files.get("app.ts")).toBe("api\nweb\n");
    await expect(worktrees.lanesOfTask(TASK_ID)).resolves.toEqual([]);
  });

  it("starts the resolving agent with the model and effort a merge step's resolve: names", async () => {
    const { resolving } = await conflictingParts(
      "/parts-resolved add a button",
    );

    expect(resolving?.step).toMatchObject({
      model: "opus",
      effort: "high",
      conversation: { kind: "new" },
    });
  });

  it("holds the merge when the agent leaves markers, and leaving the part out puts the task's files back as they were before it", async () => {
    const { scripts, files, worktrees, flows } = await conflictingParts();

    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      const [playing] = await flows.taskRuns([TASK_ID]);
      expect(
        playing?.steps.find((step) => step.merge !== null)?.merge?.failure,
      ).toBe("markers");
    });
    const runId = scripts[0]?.runId ?? "";
    const [playing] = await flows.taskRuns([TASK_ID]);
    const seq = playing?.steps.find((step) => step.merge !== null)?.seq ?? -1;
    await expect(
      bed.commands.execute(
        new LeaveLaneOutCommand({ runId, seq, lane: "web" }),
      ),
    ).resolves.toBe(true);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(3);
    });

    expect(files.get("app.ts")).toBe("api\n");
    await expect(worktrees.lanesOfTask(TASK_ID)).resolves.toEqual([]);
  });

  it("holds the merge when the agent's session stops on an error", async () => {
    const { flows, files } = await conflictingParts();

    bed.receiver.deliver({ token: hookToken, event: "StopFailure", body: {} });

    await vi.waitFor(async () => {
      const [playing] = await flows.taskRuns([TASK_ID]);
      expect(
        playing?.steps.find((step) => step.merge !== null)?.merge?.failure,
      ).toBe("agent");
    });
    expect(files.get("app.ts")).toContain("<<<<<<<");
  });

  it("plays two own skill variants at once, each Claude session in its lane worktree on its lane's ports, brings their artifacts back and goes on from the task's session", async () => {
    await bed.module.close();
    await bootWith({ imports: [CoreScriptModule] });
    const worktrees = bed.module.get(WorktreeService);
    const scripts = bed.module.get(ScriptService, { strict: false });
    const disk = inMemoryDiskOf(bed);
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    await launch("/skill-lanes add a button");
    const runId = (await runOf())?.runId ?? "";
    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      expect(await worktrees.lanesOfTask(TASK_ID)).toHaveLength(2);
      const run = await repository.getById(runId);
      expect(run?.stepAt(3)?.sessionId).not.toBeNull();
    });
    const run = await repository.getById(runId);
    const laneSessions = [2, 3].map((seq) => run?.stepAt(seq)?.sessionId ?? "");
    const lanes = await worktrees.lanesOfTask(TASK_ID);

    vi.spyOn(sessions, "turn").mockRejectedValueOnce(new Error("held"));
    for (const sessionId of laneSessions) {
      await sessions.start({ sessionId }, async (start) => {
        hookToken = start.env.VERDIKT_HOOK_TOKEN ?? "";
        const { cwd, env } = await scripts.shellPlace({
          taskId: start.taskId,
          laneId: start.laneId,
        });
        await disk.write({
          path: `${start.env.VERDIKT_ARTIFACTS_DIR ?? ""}/where.txt`,
          bytes: new TextEncoder().encode(`${cwd} ${env.VERDIKT_PORT ?? ""}`),
        });
      });
      replyEnds(DONE_REPLY);
    }

    await vi.waitFor(async () => {
      expect((await repository.getById(runId))?.stepAt(4)?.status).toBe(
        "suspended",
      );
    });
    const worktree = (await worktrees.placeOf(TASK_ID))?.path ?? "";
    const ports = bed.module.get(PortService);
    const written = await Promise.all(
      lanes.map(async (lane, index) => {
        const label = index === 0 ? "careful" : "terse";
        const range = await ports.findLane(lane.laneId);
        return {
          read: disk.read(
            `${worktree}/.verdikt/runs/${run?.key ?? ""}/draft/${label}/where.txt`,
          ),
          expected: `${lane.path} ${String(range?.base ?? "")}`,
        };
      }),
    );
    expect(written.map(({ read }) => read)).toEqual(
      written.map(({ expected }) => expected),
    );
    expect(new Set(written.map(({ read }) => read)).size).toBe(2);
    const states = new Map(
      (await sessionsOfTask()).map(({ id, state }) => [id, state]),
    );
    expect(laneSessions.map((id) => states.get(id))).toEqual(["on", "off"]);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "the session a flow step leaves stays on",
        fields: expect.objectContaining({ runId, seq: 2 }),
      }),
    );
    await expect(
      bed.module.get(FlowService).relayAnswer({
        runId,
        seq: 4,
        choice: "terse",
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toBe("answered");
    await vi.waitFor(async () => {
      expect(
        (await repository.getById(runId))?.stepAt(5)?.sessionId,
      ).toBeTruthy();
    });
    expect(await worktrees.lanesOfTask(TASK_ID)).toEqual([]);
    const review =
      (await repository.getById(runId))?.stepAt(5)?.sessionId ?? "";
    const start = await sessions.startOf(review);
    expect(start.laneId).toBeNull();
  });

  it("starts a flow whose first step plays run: variants with its first variant, never with the script of the step that holds them", async () => {
    const scripts: FlowScriptStepStartedEvent["props"][] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });

    await createTask("/tried-first add a button");

    await vi.waitFor(() => {
      expect(scripts).not.toHaveLength(0);
    });
    expect(scripts.map(({ seq }) => seq)).toEqual([1]);
    const run = await storedRun(scripts[0]?.runId ?? "");
    expect(run?.stepAt(0)?.startCommit).toEqual(expect.any(String));
  });

  async function variantsTried(
    prompt: string,
    playing = 1,
  ): Promise<FlowScriptStepStartedEvent["props"][]> {
    const scripts: FlowScriptStepStartedEvent["props"][] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowScriptStepStartedEvent))
      .subscribe((event) => scripts.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/try.sh": TRY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/try.sh",
      content: TRY,
      fingerprint: trust.fingerprintOf(TRY),
    });
    await launch(prompt);
    replyEnds(DONE_REPLY);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(playing);
    });
    return scripts;
  }

  function budgetEndsScripts(): void {
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowBudgetReachedEvent))
      .subscribe(({ props: { runId, seq } }) => {
        void bed.module.get(FlowService).scriptStepEnded({
          runId,
          seq,
          status: "success",
          outputs: {},
        });
      });
  }

  async function storedRun(runId: string) {
    return bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
  }

  it("ends a run: variant whose budget of minutes ran out, notes it, and plays the next variant, an item's budget replacing the step's", async () => {
    const reached: FlowBudgetReachedEvent["props"][] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowBudgetReachedEvent))
      .subscribe((event) => reached.push(event.props));
    budgetEndsScripts();
    const scripts = await variantsTried("/budgeted add a button");
    const careful = scripts[0];
    if (careful === undefined) throw new Error("no variant started");

    bed.clock.advance(29 * 60_000);
    await expect(storedRun(careful.runId)).resolves.toMatchObject({
      status: "running",
    });
    bed.clock.advance(60_000);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(2);
    });
    bed.clock.advance(5 * 60_000);
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(3);
    });

    const run = await storedRun(careful.runId);
    expect(run?.stepAt(careful.seq)).toMatchObject({
      status: "success",
      budgetReachedAt: new Date(FAKE_CLOCK_START.getTime() + 30 * 60_000),
    });
    expect(run?.stepAt(scripts[1]?.seq ?? 0)?.budgetReachedAt).toEqual(
      new Date(FAKE_CLOCK_START.getTime() + 35 * 60_000),
    );
    expect(reached.map(({ label, kind }) => ({ label, kind }))).toEqual([
      { label: "careful", kind: "script" },
      { label: "terse", kind: "script" },
    ]);
  });

  it("sets nothing aside and plays no next variant while the script of a variant past its budget still runs", async () => {
    const scripts = await variantsTried("/budgeted add a button");
    const { runId, seq } = scripts[0] ?? { runId: "", seq: 0 };
    bed.clock.advance(30 * 60_000);
    await vi.waitFor(async () => {
      expect((await storedRun(runId))?.stepAt(seq)?.budgetReachedAt).toEqual(
        new Date(FAKE_CLOCK_START.getTime() + 30 * 60_000),
      );
    });

    const run = await storedRun(runId);
    expect(run?.stepAt(seq)?.status).toBe("running");
    expect(run?.variantPhase()?.kind).toBe("playing");
    expect(scripts).toHaveLength(1);

    await bed.module
      .get(FlowService)
      .scriptStepEnded({ runId, seq, status: "success", outputs: {} });
    await vi.waitFor(() => {
      expect(scripts).toHaveLength(2);
    });
  });

  it("limits the tokens of a skill variant's session, ends it when the session says the limit is crossed, and times the next by its own budget", async () => {
    const limits = vi.spyOn(bed.module.get(SessionService), "limitTokens");
    await launch("/tokened add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    async function itemSession(seq: number): Promise<string> {
      let sessionId: string | null = null;
      await vi.waitFor(async () => {
        const run = await repository.bySessionId(SESSION_ID);
        sessionId = run?.stepAt(seq)?.sessionId ?? null;
        expect(sessionId).not.toBeNull();
      });
      return sessionId ?? "";
    }
    replyEnds(DONE_REPLY);
    const claude = await itemSession(2);
    await started(claude);
    await vi.waitFor(() => {
      expect(limits).toHaveBeenCalledWith(claude, 400_000);
    });
    vi.spyOn(sessions, "turn").mockRejectedValueOnce(new Error("held"));

    bed.module
      .get(EventBus)
      .publish(
        new SessionTokensReachedEvent({ sessionId: claude, taskId: TASK_ID }),
      );
    const codex = await itemSession(3);
    await started(codex);
    bed.clock.advance(10 * 60_000);

    await vi.waitFor(async () => {
      const run = await repository.bySessionId(SESSION_ID);
      expect(run?.stepAt(3)?.budgetReachedAt).toEqual(
        new Date(FAKE_CLOCK_START.getTime() + 10 * 60_000),
      );
    });
    const run = await repository.bySessionId(SESSION_ID);
    expect(run?.stepAt(2)).toMatchObject({
      status: "success",
      budgetReachedAt: FAKE_CLOCK_START,
    });
    expect(limits).toHaveBeenCalledTimes(1);
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "the session of a variant past its budget stays on",
        fields: expect.objectContaining({ runId: run?.id, sessionId: claude }),
      }),
    );
  });

  it("watches again at start-up the budget of the variant that runs, from when it started", async () => {
    budgetEndsScripts();
    const scripts = await variantsTried("/budgeted add a button");
    const budgets = bed.module.get(FlowBudgetService);
    budgets.onModuleDestroy();
    bed.clock.advance(31 * 60_000);

    await budgets.onApplicationBootstrap();

    await vi.waitFor(() => {
      expect(scripts).toHaveLength(2);
    });
    const run = await storedRun(scripts[0]?.runId ?? "");
    expect(run?.stepAt(scripts[0]?.seq ?? 0)?.budgetReachedAt).toEqual(
      new Date(FAKE_CLOCK_START.getTime() + 31 * 60_000),
    );
  });

  it("asks a choose: step of a person and its notify: script, takes the first valid answer with who gave it, and goes on", async () => {
    const opened: FlowAskOpenedEvent["props"][] = [];
    const closed: FlowAskClosedEvent["props"][] = [];
    const bus = bed.module.get(EventBus);
    bus
      .pipe(ofType(FlowAskOpenedEvent))
      .subscribe((event) => opened.push(event.props));
    bus
      .pipe(ofType(FlowAskClosedEvent))
      .subscribe((event) => closed.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/notify.sh": NOTIFY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/notify.sh",
      content: NOTIFY,
      fingerprint: trust.fingerprintOf(NOTIFY),
    });
    await launch("/picked add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    async function itemSession(seq: number): Promise<string> {
      let sessionId: string | null = null;
      await vi.waitFor(async () => {
        const run = await repository.bySessionId(SESSION_ID);
        sessionId = run?.stepAt(seq)?.sessionId ?? null;
        expect(sessionId).not.toBeNull();
      });
      return sessionId ?? "";
    }
    replyEnds(DONE_REPLY);
    await started(await itemSession(2));
    replyEnds(DONE_REPLY);
    await started(await itemSession(3));
    replyEnds(DONE_REPLY);
    await vi.waitFor(() => {
      expect(opened).toHaveLength(1);
    });
    const runId = opened[0]?.runId ?? "";
    const flows = bed.module.get(FlowService);
    const answerer = {
      kind: "script" as const,
      by: "@ana",
      via: "Slack #ship",
      note: null,
      script: "scripts/notify.sh",
    };

    expect(opened[0]).toMatchObject({
      taskId: TASK_ID,
      seq: 4,
      askId: `${runId}/4`,
      flow: "picked",
      script: { path: "scripts/notify.sh", content: NOTIFY },
      secrets: [],
      input: {
        ask: "choose",
        question: "Which one goes on?",
        flow: "picked",
        run: runId,
        step: "pick",
        with: {},
        variants: [
          expect.objectContaining({
            label: "claude",
            kind: "skill",
            minutes: 0,
            rank: null,
          }),
          expect.objectContaining({
            label: "codex",
            kind: "skill",
            minutes: 0,
            rank: null,
          }),
        ],
      },
    });
    expect(
      opened[0]?.input.variants.map((variant) =>
        Object.keys(variant).toSorted(),
      ),
    ).toEqual([NOTIFY_VARIANT_KEYS, NOTIFY_VARIANT_KEYS]);
    await expect(
      flows.relayAnswer({ runId, seq: 4, choice: "gemini", answerer }),
    ).resolves.toBe("unknown-choice");
    await expect(flows.notifyFailed({ runId, seq: 4 })).resolves.toBe(true);
    const stored = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    if (stored === null) throw new Error("the run was not kept");
    expect(
      bed.module.get(FlowRunViewService).suspensionOf(stored, 4),
    ).toMatchObject({
      kind: "choice",
      variantStep: true,
      notify: { script: "scripts/notify.sh", failed: true },
    });

    await expect(
      flows.relayAnswer({ runId, seq: 4, choice: "codex", answerer }),
    ).resolves.toBe("answered");

    expect(closed).toEqual([{ runId, seq: 4, askId: `${runId}/4` }]);
    await expect(
      flows.relayAnswer({ runId, seq: 4, choice: "claude", answerer }),
    ).resolves.toBe("closed");
    await vi.waitFor(async () => {
      await expect(sessionsOfTask()).resolves.toHaveLength(4);
    });
    const answered = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    if (answered === null) throw new Error("the run was not kept");
    expect(
      bed.module.get(FlowRunViewService).answerOf(answered, 4),
    ).toMatchObject({ ...answerer, choice: "codex" });
  });

  it("relays a confirm: true step to its notify: script, which approves it with approve", async () => {
    const opened: FlowAskOpenedEvent["props"][] = [];
    bed.module
      .get(EventBus)
      .pipe(ofType(FlowAskOpenedEvent))
      .subscribe((event) => opened.push(event.props));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/notify.sh": NOTIFY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/notify.sh",
      content: NOTIFY,
      fingerprint: trust.fingerprintOf(NOTIFY),
    });
    await launch("/relayed add a button");

    await next(0);

    expect(opened[0]?.input).toMatchObject({
      ask: "confirm",
      question: "/implement add a button",
      variants: [
        expect.objectContaining({ label: "approve" }),
        expect.objectContaining({ label: "reject" }),
      ],
    });
    const runId = opened[0]?.runId ?? "";
    await expect(
      bed.module.get(FlowService).relayAnswer({
        runId,
        seq: 1,
        choice: "approve",
        answerer: {
          kind: "script",
          by: null,
          via: null,
          note: null,
          script: "scripts/notify.sh",
        },
      }),
    ).resolves.toBe("answered");
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("ends the run when a step that waits for approval is rejected", async () => {
    await launch("/gated add a button");
    const runId =
      (
        await bed.module
          .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
          .bySessionId(SESSION_ID)
      )?.id ?? "";
    await next(0);

    await expect(
      bed.module.get(FlowStepAnswerService).rejected({
        runId,
        seq: 1,
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toBe(true);

    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .getById(runId);
    expect(run?.status).toBe("canceled");
    await expect(sessionsOfTask()).resolves.toHaveLength(1);
  });

  it("keeps a step that waits for approval suspended when its approved session cannot start, so Approve starts it again", async () => {
    await launch("/gated add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const runId = (await repository.bySessionId(SESSION_ID))?.id ?? "";
    await next(0);
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );
    const service = bed.module.get(FlowStepAnswerService);

    await expect(
      service.approved({
        runId,
        seq: 1,
        answerer: IN_APP_ANSWERER,
      }),
    ).rejects.toThrow("the step could not start");

    const run = await repository.getById(runId);
    expect(run?.status).toBe("suspended");
    expect(run?.stepAt(1)?.status).toBe("suspended");
    expect(run?.stepAt(1)?.sessionId).toBeNull();
    await expect(
      service.approved({
        runId,
        seq: 1,
        answerer: IN_APP_ANSWERER,
      }),
    ).resolves.toEqual({
      kind: "session",
      sessionId: expect.any(String),
    });
  });

  it("fails the next step and says why when its session cannot be created, so Retry starts that step again", async () => {
    await launch("/ship add a button");
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );

    await next(0);

    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const [run] = await repository.findAll();
    expect(run?.status).toBe("waiting");
    expect(run?.stepAt(0)?.status).toBe("success");
    expect(run?.stepAt(1)).toMatchObject({
      status: "failed",
      sessionId: null,
      failure: "The session of this step could not be created.",
    });
    const { runs } = await bed.queries.execute(
      new ListTaskRunsQuery({ taskIds: [TASK_ID] }),
    );
    expect(runs[0]?.steps.map(({ keepFailure }) => keepFailure)).toEqual([
      null,
      "The session of this step could not be created.",
    ]);

    const again = await bed.module
      .get(FlowService)
      .rerunStep({ runId: run?.id ?? "", seq: 1 });
    expect(again).toEqual({ kind: "session", sessionId: expect.any(String) });
    const step = await started(await nextSessionOf());
    expect(step.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:implement add a button",
    ]);
  });

  it("fails the step whose session ends before it replied, and says how it ended", async () => {
    await launch("/ship add a button");

    await sessions.ended(SESSION_ID, { code: 1, signal: null, error: null });

    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    await vi.waitFor(async () => {
      const run = await repository.bySessionId(SESSION_ID);
      expect(run?.status).toBe("waiting");
      expect(run?.stepAt(0)).toMatchObject({
        status: "failed",
        failure: "Its session ended before the step did (exit code 1).",
      });
    });
  });

  it("leaves the run as it is when the app quits, for the next start to interrupt it", async () => {
    await launch("/ship add a button");

    await sessions.quitting();
    await sessions.ended(SESSION_ID, { code: 0, signal: null, error: null });

    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    expect(run?.status).toBe("running");
  });

  it("takes back at start-up a step whose session was never created, so Next starts that step again", async () => {
    await launch("/ship add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const [run] = await repository.findAll();
    const lost =
      run?.advance({
        fromSeq: 0,
        nextSessionId: "lost-session",
        at: new Date(),
      }) ?? null;
    if (run === undefined || lost === null) {
      throw new Error("the first step could not be handed over");
    }
    await repository.save(run);

    await bed.module.get(FlowService).onApplicationBootstrap();

    await expect(runOf()).resolves.toMatchObject({ next: null });
    await expect(runOf("lost-session")).resolves.toBeNull();
    await expect(next(0)).resolves.toMatchObject({
      next: { kind: "session", sessionId: expect.any(String) },
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("keeps at start-up a step that failed to start, with its reason", async () => {
    await launch("/ship add a button");
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );
    await next(0);

    await bed.module.get(FlowService).onApplicationBootstrap();

    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    expect(run?.stepAt(1)).toMatchObject({
      status: "failed",
      failure: "The session of this step could not be created.",
    });
  });

  it("interrupts at start-up a run whose step's claude is gone, and runs it again once a prompt is submitted in that step", async () => {
    await launch("/ship add a button");

    await bed.module.get(FlowService).onApplicationBootstrap();

    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    await expect(runOf()).resolves.toMatchObject({
      runId: run?.id,
      status: "interrupted",
      stepIndex: 0,
    });
    promptSubmitted();
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({ status: "running" });
    });
  });

  it("recovers at start-up each run as it is stored when its turn comes, keeping what a hook changed after the runs were read", async () => {
    await launch("/ship add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const read = repository.unfinished.bind(repository);
    vi.spyOn(repository, "unfinished").mockImplementation(async () => {
      const runs = await read();
      replyEnds("I have a question before I go on.");
      await vi.waitFor(async () => {
        await expect(runOf()).resolves.toMatchObject({ status: "waiting" });
      });
      return runs;
    });

    await bed.module.get(FlowService).onApplicationBootstrap();

    await expect(runOf()).resolves.toMatchObject({ status: "waiting" });
  });

  it("tells the script module which script steps play a lane", async () => {
    const lanes = await variantsTried("/lanes add a button", 2);

    expect(lanes.map(({ lane }) => lane)).toEqual([true, true]);
  });

  it("fails the retry of a skill lane whose worktree is gone, and starts no session in the task's worktree", async () => {
    await bed.module.close();
    await bootWith({ imports: [CoreScriptModule] });
    const worktrees = bed.module.get(WorktreeService);
    const flows = bed.module.get(FlowService);
    await launch("/skill-lanes add a button");
    const runId = (await runOf())?.runId ?? "";
    replyEnds(DONE_REPLY);
    await vi.waitFor(async () => {
      expect((await storedRun(runId))?.stepAt(3)?.sessionId).toEqual(
        expect.any(String),
      );
      expect(await worktrees.lanesOfTask(TASK_ID)).toHaveLength(2);
    });
    await flows.onApplicationBootstrap();
    await worktrees.removeLanes(
      (await worktrees.lanesOfTask(TASK_ID)).map(({ laneId }) => laneId),
    );
    const stepStarted = vi.spyOn(sessions, "startStep");
    const created = vi.spyOn(sessions, "create");

    await flows.rerunStep({ runId, seq: 2 });

    expect(stepStarted).not.toHaveBeenCalled();
    expect(created).not.toHaveBeenCalled();
    expect((await storedRun(runId))?.stepAt(2)).toMatchObject({
      status: "failed",
      failure: LANE_GONE,
    });
  });

  it("interrupts at start-up the lanes that still ran when the app stopped, even once the last one had ended", async () => {
    const scripts = await variantsTried("/lanes add a button", 2);
    const last = scripts[1];
    if (last === undefined) throw new Error("no lane started");
    const flows = bed.module.get(FlowService);
    await flows.scriptStepEnded({
      runId: last.runId,
      seq: last.seq,
      status: "success",
      outputs: {},
    });

    await flows.onApplicationBootstrap();

    const run = await storedRun(last.runId);
    expect(run?.status).toBe("interrupted");
    expect(run?.stepAt(scripts[0]?.seq ?? 0)?.status).toBe("interrupted");
    expect(run?.stepAt(last.seq)?.status).toBe("success");
  });

  it("recovers the other runs at start-up when one of them cannot be read, and says which", async () => {
    await launch("/ship add a button");
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    const [run] = await repository.findAll();
    if (run === undefined) throw new Error("no run");
    const unreadable = "0190a3c2-7b1e-7c00-8000-0000000000ee";
    const recovery = bed.module.get(FlowRunRecoveryService);
    vi.spyOn(recovery, "unfinished").mockResolvedValue([unreadable, run.id]);
    const read = repository.getById.bind(repository);
    vi.spyOn(repository, "getById").mockImplementation((id) =>
      id === unreadable
        ? Promise.reject(new Error("unreadable snapshot"))
        : read(id),
    );

    await bed.module.get(FlowService).onApplicationBootstrap();

    await expect(runOf()).resolves.toMatchObject({ status: "interrupted" });
    expect(bed.logger.entries).toContainEqual(
      expect.objectContaining({
        message: "an unfinished run stays as the app left it",
        fields: expect.objectContaining({ runId: unreadable }),
      }),
    );
  });

  it("keeps no run whose first session was never created before the app stopped", async () => {
    const cut = new Error("the app stopped here");
    vi.spyOn(bed.module.get(SessionService), "create").mockRejectedValue(cut);
    const repository =
      bed.module.get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY);
    vi.spyOn(repository, "delete").mockRejectedValueOnce(cut);
    await expect(launch("/ship add a button")).rejects.toThrow(
      "the app stopped here",
    );
    await expect(repository.findAll()).resolves.toHaveLength(1);

    await bed.module.get(FlowService).onApplicationBootstrap();

    await expect(repository.findAll()).resolves.toEqual([]);
  });

  it("fails the step it could not pick up at start-up, with a reason the run shows", async () => {
    await launch("/ship add a button");
    vi.spyOn(
      bed.module.get(SubFlowService),
      "resumedOnFlowStep",
    ).mockRejectedValueOnce(new Error("gone"));

    await bed.module.get(FlowService).onApplicationBootstrap();

    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    expect(run?.stepAt(0)).toMatchObject({
      status: "failed",
      failure: "This step could not be picked up after Verdikt restarted.",
    });
  });

  it("opens an ask's notify: script again at start-up, without notifying the person a second time", async () => {
    const opened: FlowAskOpenedEvent["props"][] = [];
    const suspended: string[] = [];
    const bus = bed.module.get(EventBus);
    bus
      .pipe(ofType(FlowAskOpenedEvent))
      .subscribe((event) => opened.push(event.props));
    bus
      .pipe(ofType(FlowStepSuspendedEvent))
      .subscribe((event) => suspended.push(event.props.runId));
    bed.flowDisk.putScripts(FLOW_BED_ROOT, { "scripts/notify.sh": NOTIFY });
    const trust = bed.module.get(TrustService);
    await trust.approve({
      root: FLOW_BED_ROOT,
      script: "scripts/notify.sh",
      content: NOTIFY,
      fingerprint: trust.fingerprintOf(NOTIFY),
    });
    await launch("/relayed add a button");
    await next(0);
    expect(opened).toHaveLength(1);

    await bed.module.get(FlowService).onApplicationBootstrap();

    expect(opened).toHaveLength(2);
    expect(opened[1]).toEqual(opened[0]);
    await bed.module.get(FlowService).openAsksAgain(TASK_ID);
    expect(opened).toHaveLength(3);
    await bed.module.get(FlowService).openAsksAgain("another-task");
    expect(opened).toHaveLength(3);
    expect(suspended).toHaveLength(1);
  });

  it("keeps running at start-up a run whose step's claude still runs", async () => {
    await launch("/ship add a button");
    await bed.module.get(ProcessService).start({
      owner: { kind: "session", id: SESSION_ID },
      command: FAKE_CLAUDE.path,
      args: [],
      cwd: "/work",
    });

    await bed.module.get(FlowService).onApplicationBootstrap();

    await expect(runOf()).resolves.toMatchObject({ status: "running" });
  });

  it("runs again when a prompt is submitted in a step whose reply ended, and tells whoever watches", async () => {
    await launch("/ship add a button");
    replyEnds("I have a question before I go on.");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.toMatchObject({ status: "waiting" });
    });
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchRuns({ signal: stop.signal });
    await changes.next();

    promptSubmitted();

    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: SESSION_ID },
    });
    stop.abort();
    await changes.return(undefined);
    await expect(runOf()).resolves.toMatchObject({ status: "running" });
  });

  it("tells whoever watches when a lane worktree of a run is made or removed, after the run's last change", async () => {
    await launch("/ship add a button");
    const runId = (await runOf())?.runId ?? "";
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchRuns({ signal: stop.signal });
    await changes.next();
    const bus = bed.module.get(EventBus);

    bus.publish(
      new LaneWorktreeReadyEvent("lane-1", TASK_ID, runId, 1, "/lanes/api"),
    );
    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: SESSION_ID },
    });
    bus.publish(new LaneWorktreeRemovedEvent("lane-1", TASK_ID, runId));
    await expect(changes.next()).resolves.toEqual({
      done: false,
      value: { sessionId: SESSION_ID },
    });
    stop.abort();
    await changes.return(undefined);
  });

  it("counts a marker only for the step whose reply carried it, even once Next moved on", async () => {
    await launch("/ship add a button");
    await next(0);
    const nextId = await nextSessionOf();

    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0, nextId)),
    ).resolves.toBe(false);
    await expect(runOf(nextId)).resolves.toMatchObject({
      stepIndex: 1,
      next: null,
    });
  });

  it("starts no step when the runs cannot be recorded, and a new Next starts it", async () => {
    await launch("/ship add a button");
    vi.spyOn(bed.module.get(FLOW_RUN_REPOSITORY), "save").mockRejectedValueOnce(
      new Error("the run could not be saved"),
    );

    await expect(next(0)).rejects.toThrow("the run could not be saved");
    await expect(sessionsOfTask()).resolves.toHaveLength(1);
    await expect(runOf()).resolves.toMatchObject({ next: null });

    await expect(next(0)).resolves.toMatchObject({
      next: { kind: "session", sessionId: expect.any(String) },
    });
    await expect(sessionsOfTask()).resolves.toHaveLength(2);
  });

  it("tells whoever starts watching the session of each step", async () => {
    await launch("/ship add a button");
    await next(0);
    const nextId = await nextSessionOf();

    await expect(firstChanges(2)).resolves.toEqual([
      { sessionId: SESSION_ID },
      { sessionId: nextId },
    ]);
  });

  it("tells the step a session plays until that step ends or its run is stopped", async () => {
    const flows = bed.module.get(FlowService);
    await expect(flows.stepPlayedBy(SESSION_ID)).resolves.toBeNull();
    await launch("/ship add a button");
    const runId = (await runOf())?.runId ?? "";

    await expect(flows.stepPlayedBy(SESSION_ID)).resolves.toEqual({
      runId,
      taskId: TASK_ID,
      seq: 0,
    });
    await next(0);
    const nextId = await nextSessionOf();
    await expect(flows.stepPlayedBy(SESSION_ID)).resolves.toBeNull();
    await expect(flows.stepPlayedBy(nextId)).resolves.toMatchObject({ seq: 1 });
    await flows.stepFailed({ runId, seq: 1, reason: "It broke.", err: null });
    await expect(flows.stepPlayedBy(nextId)).resolves.toBeNull();
  });

  it("fails the next step when the marker's next step cannot start", async () => {
    await launch("/ship add a button");
    vi.spyOn(sessions, "startStep").mockRejectedValueOnce(
      new Error("the step could not start"),
    );

    await bed.module.get(FlowService).replyEnded(doneAt(0));

    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    expect(run?.stepAt(1)).toMatchObject({
      status: "failed",
      failure: "The session of this step could not be created.",
    });
  });

  it("adds a session to a task from a flow token, titled by its first step, and records its run", async () => {
    await createTask("Fix the login");

    const added = await addFlowSession(bed, {
      id: ADDED_ID,
      taskId: TASK_ID,
      prompt: "/pair the logout",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });

    expect(added.flowStep).toBeNull();
    expect(added.session?.title).toBe("/research the logout");
    await vi.waitFor(async () => {
      await expect(
        bed.queries.execute(new GetFlowRunQuery({ sessionId: ADDED_ID })),
      ).resolves.toMatchObject({ flowName: "pair", stepIndex: 0 });
    });
    const first = await sessions.startOf(ADDED_ID);
    expect(first.args.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:research the logout",
    ]);
  });

  it("starts a flow from its token in a task whose worktree is still being made", async () => {
    vi.spyOn(bed.git, "addWorktree").mockReturnValue(
      new Promise(() => undefined),
    );
    void createTask("Fix the login");
    await vi.waitFor(async () => {
      await expect(
        bed.module.get(WorktreeService).startOf(TASK_ID),
      ).resolves.toMatchObject({ repoId: bed.repoId });
    });

    const added = await addFlowSession(bed, {
      id: ADDED_ID,
      taskId: TASK_ID,
      prompt: "/pair the logout",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });

    expect(added.session?.title).toBe("/research the logout");
  });

  it("records the run before it creates the session, so a run that cannot be recorded leaves no session", async () => {
    vi.spyOn(bed.module.get(FLOW_RUN_REPOSITORY), "save").mockRejectedValueOnce(
      new Error("the run could not be saved"),
    );

    await expect(createTask("/ship add a button")).rejects.toThrow(
      "the run could not be saved",
    );
    expect((await sessions.forTasks([TASK_ID])).get(TASK_ID) ?? []).toEqual([]);
  });

  it("refuses a launch whose first item calls a skill the repo does not have, recording no run and no session", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "deploy-each",
        text: 'steps:\n  - skill: implement\n    foreach: |\n      [{"label": "deep", "skill": "deploy"}]\n',
      },
    ]);

    await expect(createTask("/deploy-each")).rejects.toThrow(
      "The item deep calls /deploy, a skill this repo does not have.",
    );
    expect(
      await bed.module
        .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
        .ofTasks([TASK_ID]),
    ).toEqual([]);
    expect(await sessionsOfTask()).toEqual([]);
  });

  it("reports why the session could not be created even when its run cannot be removed", async () => {
    vi.spyOn(sessions, "create").mockRejectedValueOnce(
      new Error("the session could not be created"),
    );
    vi.spyOn(
      bed.module.get(FLOW_RUN_REPOSITORY),
      "delete",
    ).mockRejectedValueOnce(new Error("the run could not be removed"));

    await expect(createTask("/ship add a button")).rejects.toThrow(
      "the session could not be created",
    );
  });

  it("has the run of a flow session recorded once the session is created", async () => {
    await createTask("/ship add a button");

    await expect(runOf()).resolves.toMatchObject({ stepIndex: 0 });
  });

  it("names the flow, its level, its run and the skill of a step a session of the run is in", async () => {
    await createTask("/ship add a button");
    await vi.waitFor(async () => {
      await expect(runOf()).resolves.not.toBeNull();
    });
    const flows = bed.module.get(FlowService);
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);

    expect(run?.id).not.toBe(SESSION_ID);
    await expect(flows.stepOf(SESSION_ID, 0)).resolves.toEqual({
      flow: "ship",
      level: "project",
      run: run?.id,
      step: 0,
      steps: 3,
      skill: "research",
    });
    await expect(flows.stepOf(SESSION_ID, 1)).resolves.toBeNull();
    await expect(flows.stepOf(ADDED_ID, 0)).resolves.toBeNull();
  });

  it("reads a flow token after leading spaces, and looks for no flow in a prompt that does not start with /", async () => {
    const files = vi.spyOn(bed.flowDisk, "files");
    const flows = bed.module.get(FlowService);
    const asked = {
      repoId: bed.repoId,
      choices: {
        model: "opus",
        effort: "high" as const,
        permissionMode: "own" as const,
        fastMode: false,
      },
      inputs: null,
      from: "base" as const,
      taskId: null,
    };

    await expect(
      flows.expand({ startRef: null, ...asked, prompt: "Fix the login" }),
    ).resolves.toBeNull();
    expect(files).not.toHaveBeenCalled();
    await expect(
      flows.expand({ startRef: null, ...asked, prompt: "  /ship it" }),
    ).resolves.toMatchObject({ title: "it" });
  });

  it("refuses a second session under the id of a flow session, whose run stays as it is", async () => {
    await launch("/ship add a button");
    await next(0);
    const before = await runOf();

    await expect(
      addFlowSession(bed, {
        id: SESSION_ID,
        taskId: TASK_ID,
        prompt: "/pair the logout",
        model: "opus",
        effort: "high",
        permissionMode: "own",
        fastMode: false,
      }),
    ).rejects.toThrow("a flow run already has this session");
    await expect(runOf()).resolves.toEqual(before);
  });

  it("leaves no run of a session that could not be created, so the same id can be used again", async () => {
    vi.spyOn(sessions, "create").mockRejectedValueOnce(
      new Error("the session could not be created"),
    );

    await expect(createTask("/ship add a button")).rejects.toThrow(
      "the session could not be created",
    );
    await expect(runOf()).resolves.toBeNull();

    await createTask("/ship add a button");
    await expect(runOf()).resolves.toMatchObject({ stepIndex: 0 });
  });

  it("refuses Next step on a session that runs no flow, and hears no marker of it", async () => {
    await createTask("Fix the login");

    await expect(next(0)).rejects.toThrow("this session runs no flow");
    await expect(
      bed.module.get(FlowService).replyEnded(doneAt(0)),
    ).resolves.toBe(false);
  });

  it("says whether the marker started the next step", async () => {
    await launch("/ship add a button");
    const flows = bed.module.get(FlowService);

    await expect(
      flows.replyEnded({ ...doneAt(0), lastAssistantMessage: "A question." }),
    ).resolves.toBe(false);
    await expect(flows.replyEnded(doneAt(0))).resolves.toBe(true);
  });

  it("logs a run left behind by a session that could not be created", async () => {
    vi.spyOn(bed.module.get(FLOW_RUN_REPOSITORY), "delete").mockRejectedValue(
      new Error("the run could not be removed"),
    );
    vi.spyOn(sessions, "create").mockRejectedValueOnce(
      new Error("the session could not be created"),
    );

    await expect(createTask("/ship add a button")).rejects.toThrow(
      "the session could not be created",
    );
    expect(bed.logger.messages("error")).toEqual([
      "the run of a session not created stays recorded",
    ]);
  });

  it("starts all the same, and says so, when the runs cannot be read at start-up", async () => {
    vi.spyOn(
      bed.module.get(FLOW_RUN_REPOSITORY),
      "unfinished",
    ).mockRejectedValueOnce(new Error("the runs could not be read"));

    await bed.module.get(FlowService).onApplicationBootstrap();

    expect(bed.logger.messages("error")).toEqual([
      "the unfinished runs stay as the app left them",
    ]);
  });

  it("tells a watcher each change once, as it comes, until it leaves", async () => {
    await launch("/ship add a button");
    const stop = new AbortController();
    const changes = bed.module
      .get(FlowService)
      .watchRuns({ signal: stop.signal });
    await expect(changes.next()).resolves.toMatchObject({
      value: { sessionId: SESSION_ID },
    });

    const live = changes.next();
    await next(0);
    const second = await nextSessionOf();
    await expect(live).resolves.toMatchObject({
      value: { sessionId: SESSION_ID },
    });
    await expect(changes.next()).resolves.toMatchObject({
      value: { sessionId: second },
    });

    const later = changes.next();
    await next(1, second);
    await expect(later).resolves.toMatchObject({
      value: { sessionId: second },
    });
    await expect(changes.next()).resolves.toMatchObject({
      value: { sessionId: await nextSessionOf(second) },
    });

    const other = changes.next();
    await addFlowSession(bed, {
      id: ADDED_ID,
      taskId: TASK_ID,
      prompt: "/pair the logout",
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
    });
    await expect(other).resolves.toMatchObject({
      value: { sessionId: ADDED_ID },
    });

    const last = changes.next();
    stop.abort();
    await expect(last).resolves.toEqual({ value: undefined, done: true });
  });

  it("creates a plain task when the prompt names no flow", async () => {
    await createTask("/research the login");

    await expect(runOf()).resolves.toBeNull();
    const first = await started();
    expect(first.slice(-2)).toEqual(["--", "/research the login"]);
  });
});

describe("FlowService with the organisation plugin", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ plugin: { namespace: "northwind" } });
    bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
      { folder: "research", text: "" },
    ]);
    bed.skillDisk.put(`${PLUGIN_CLONE}/skills`, [
      { folder: "review", text: "" },
    ]);
    bed.flowDisk.put(`${PLUGIN_CLONE}/flows`, [
      {
        name: "ship",
        text: "steps:\n  - skill: northwind:review\n    then: goes-on\n  - skill: research\n",
      },
      { name: "check", text: "steps:\n  - skill: northwind:review\n" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "pair",
        text: "steps:\n  - skill: research\n  - skill: northwind:review\n",
      },
    ]);
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the organisation's flows, which may call only the organisation's skills, beside the repo's", async () => {
    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );

    expect(
      flows.map(({ token, launchable, problem }) => ({
        token,
        launchable,
        problem,
      })),
    ).toEqual([
      { token: "/northwind:check", launchable: true, problem: null },
      {
        token: "/northwind:ship",
        launchable: false,
        problem:
          "Line 4: step 2 calls /research, a skill the organisation plugin does not have.",
      },
      { token: "/pair", launchable: true, problem: null },
    ]);
  });

  it("lets a project flow call the repo's and the organisation's skills, and a personal flow any skill, the same in the Flows tab as at launch", async () => {
    bed.skillDisk.put(`${FAKE_HOME}/.claude/skills`, [
      { folder: "polish", text: "" },
    ]);
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "pair",
        text: "steps:\n  - skill: research\n  - skill: northwind:review\n",
      },
      {
        name: "shine",
        text: "steps:\n  - skill: research\n  - skill: polish\n",
      },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      {
        name: "tidy",
        text: "steps:\n  - skill: polish\n  - skill: research\n  - skill: northwind:review\n",
      },
    ]);
    const offered = [
      { token: "/pair", launchable: true, problem: null },
      {
        token: "/shine",
        launchable: false,
        problem:
          "Line 3: step 2 calls /polish, a skill this repo does not have.",
      },
      { token: "/tidy", launchable: true, problem: null },
    ];

    const { flows } = await bed.queries.execute(
      new ListFlowsQuery({ startRef: null, taskId: null, repoId: bed.repoId }),
    );
    const { groups } = await bed.queries.execute(new ListFlowGroupsQuery());

    expect(
      flows.filter((flow) => flow.level !== "organisation").map(offeredAs),
    ).toEqual(offered);
    expect(
      groups
        .flatMap((group) => group.flows)
        .filter((flow) => flow.level !== "organisation")
        .map(offeredAs)
        .toSorted((a, b) => a.token.localeCompare(b.token, "en")),
    ).toEqual(offered);
  });

  it("names an organisation flow by its namespace and name in the step a session is in", async () => {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      id: TASK_ID,
      orgId: null,
      prompt: "/northwind:check the login",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });

    await vi.waitFor(async () => {
      await expect(
        bed.module.get(FlowService).stepOf(SESSION_ID, 0),
      ).resolves.toEqual({
        flow: "northwind:check",
        level: "organisation",
        run: expect.not.stringMatching(SESSION_ID),
        step: 0,
        steps: 1,
        skill: "northwind:review",
      });
    });
  });

  it("starts an organisation flow's first step with the plugin folder", async () => {
    const sessions = bed.module.get(SessionService);
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt: "/northwind:check the login",
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
    await vi.waitFor(async () => {
      await expect(
        bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID })),
      ).resolves.toMatchObject({ flowName: "northwind:check" });
    });

    let args: string[] = [];
    await sessions.start({ sessionId: SESSION_ID }, (start) => {
      args = start.args;
      return Promise.resolve(null);
    });

    expect(args.join(" ")).toContain(`--plugin-dir ${PLUGIN_CLONE}`);
    expect(args.slice(-2)).toEqual([
      "--",
      "/verdikt-flow:northwind__review the login",
    ]);
  });

  async function launched(prompt: string): Promise<void> {
    await createFlowTask(bed, {
      startRef: null,
      inputs: null,
      from: "base",
      orgId: null,
      id: TASK_ID,
      prompt,
      session: firstSessionOf(TASK_ID, { model: "opus", effort: "high" }),
    });
  }

  async function secondStep() {
    await bed.commands.execute(
      new NextStepCommand({ sessionId: SESSION_ID, fromStep: 0 }),
    );
    const run = await bed.module
      .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
      .bySessionId(SESSION_ID);
    return { runId: run?.id ?? "", step: run?.stepAt(1) ?? null };
  }

  it("goes on from the plugin kept on the device while the server is out of reach", async () => {
    pluginServerOf(bed.module).link = "unreachable";

    await launched("/pair the login");
    const { step } = await secondStep();

    expect(step?.status).toBe("running");
    expect(step?.sessionId).not.toBeNull();
  });

  it("goes on with a flow that needs nothing of the organisation once disconnected from it", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "local",
        text: "steps:\n  - skill: research\n  - skill: research\n",
      },
    ]);
    await launched("/local the login");
    pluginServerOf(bed.module).signedIn = false;

    const { step } = await secondStep();

    expect(step?.status).toBe("running");
  });

  function beforeSkillsWereFrozen(): void {
    vi.spyOn(bed.module.get(SkillService), "frozen").mockResolvedValue({
      skills: [],
      unread: [],
    });
  }

  it("goes on with the organisation skill the run froze once disconnected from it", async () => {
    await launched("/pair the login");
    pluginServerOf(bed.module).signedIn = false;

    const { step } = await secondStep();

    expect(step?.status).toBe("running");
  });

  it("fails, saying why, a step of an older run whose skill left with the organisation, and starts it on Retry once connected again", async () => {
    beforeSkillsWereFrozen();
    await launched("/pair the login");
    const server = pluginServerOf(bed.module);
    server.signedIn = false;
    const steps = vi.spyOn(bed.module.get(SessionService), "startStep");

    const { runId, step } = await secondStep();

    expect(step?.status).toBe("failed");
    expect(step?.failure).toBe(
      "This step calls /northwind:review, a skill of the organisation plugin this device does not have now. Connect to the organisation, then retry the step.",
    );
    expect(steps).not.toHaveBeenCalled();

    server.signedIn = true;
    await expect(
      bed.module.get(FlowService).rerunStep({ runId, seq: 1 }),
    ).resolves.toMatchObject({ kind: "session" });
    expect(steps).toHaveBeenCalledTimes(1);
  });

  it("turns off the session of a step that reuses a conversation when its Retry can't open, so the next Retry goes on with that conversation", async () => {
    beforeSkillsWereFrozen();
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "together",
        text: "steps:\n  - skill: research\n  - skill: northwind:review\n    session: reuse\n",
      },
    ]);
    const sessions = bed.module.get(SessionService);
    const flows = bed.module.get(FlowService);
    const server = pluginServerOf(bed.module);
    const started = async (sessionId: string) => {
      let args: string[] = [];
      await sessions.start({ sessionId }, (start) => {
        args = start.args;
        return Promise.resolve(null);
      });
      return args;
    };
    await launched("/together the login");
    await vi.waitFor(async () => {
      await expect(
        bed.queries.execute(new GetFlowRunQuery({ sessionId: SESSION_ID })),
      ).resolves.not.toBeNull();
    });
    const [, conversation] = await started(SESSION_ID);
    const { runId, step } = await secondStep();
    const reusing = step?.sessionId ?? "";
    await started(reusing);
    await sessions.ended(reusing, null);
    await vi.waitFor(async () => {
      const run = await bed.module
        .get<FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY)
        .getById(runId);
      expect(run?.stepAt(1)?.status).toBe("failed");
    });
    const live = new Set([reusing]);
    const processes = bed.module.get(ProcessService);
    vi.spyOn(processes, "isOwnerLive").mockImplementation(({ id }) =>
      live.has(id),
    );
    vi.spyOn(processes, "reapOwner").mockImplementation(({ id }) => {
      live.delete(id);
      return Promise.resolve([]);
    });

    server.signedIn = false;
    await flows.rerunStep({ runId, seq: 1 });
    expect(sessions.isLive(reusing)).toBe(false);
    server.signedIn = true;
    const target = await flows.rerunStep({ runId, seq: 1 });

    const next = target?.kind === "session" ? target.sessionId : "";
    expect((await started(next)).slice(0, 2)).toEqual([
      "--resume",
      conversation,
    ]);
  });
});
